"""Frame-owned document edit leases (WP09B1), public server-side API.

One authority per running gateway process. Callers MUST first authenticate
with F02, resolve/authorize the workspace, and select their own fixed database
basename. Neither an Origin nor an authentication cookie is a document key.
This module is not an HTTP endpoint and does not itself grant file access.
All governed mutations must execute *inside* write_guard, retaining CAS.
"""
from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass, field
import hmac
import math
import os
from pathlib import Path
import re
import secrets
import stat
import threading
import time

LEASE_SECONDS = 90
HEARTBEAT_SECONDS = 20
_SESSION = re.compile(r"[A-Za-z0-9_-]{16,128}")
_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")


class LeaseError(Exception):
    """Stable error reason for a future authenticated transport adapter."""
    def __init__(self, code: int, reason: str, message: str):
        super().__init__(message)
        self.code = code
        self.reason = reason


@dataclass(frozen=True)
class LeaseStatus:
    held: bool
    remaining_ms: int


@dataclass(frozen=True)
class LeaseGrant:
    token: str = field(repr=False)
    remaining_ms: int = 0


@dataclass
class _Lease:
    session: str = field(repr=False)
    token: str = field(repr=False)
    identity: tuple[int, int]
    deadline: float


@dataclass
class _Slot:
    lock: object = field(default_factory=threading.Lock, repr=False)
    refs: int = 0
    lease: _Lease | None = field(default=None, repr=False)


def _session(value):
    if not isinstance(value, str) or not _SESSION.fullmatch(value):
        raise LeaseError(422, "invalid_session", "无效的编辑会话标识")


def _credential(session, token):
    _session(session)
    if not isinstance(token, str) or not _TOKEN.fullmatch(token):
        raise LeaseError(409, "lease_lost", "编辑权已失效")


def _identity(info):
    return info.st_dev, info.st_ino


class DocumentEditLeases:
    """Independent document slots; monotonic expiry; guarded write transactions.

    Instantiate only in isolated tests. Production consumers share
    DOCUMENT_EDIT_LEASES by its canonical Frame module import. A process
    restart intentionally invalidates every token. No persistence or DB writes.
    """
    def __init__(self, *, ttl_seconds=LEASE_SECONDS, clock=time.monotonic):
        if (isinstance(ttl_seconds, bool) or not isinstance(ttl_seconds, (int, float))
                or not math.isfinite(ttl_seconds) or not 1 <= ttl_seconds <= 3600):
            raise ValueError("invalid lease lifetime")
        self._ttl = ttl_seconds
        self._clock = clock
        self._registry_lock = threading.Lock()
        self._slots = {}

    @contextmanager
    def _slot(self, key):
        # Pin slots before waiting; never remove a slot with queued users.
        # Registry mutex is not held during a document transaction.
        with self._registry_lock:
            now = self._clock()
            for k, s in list(self._slots.items()):
                if s.refs == 0 and (s.lease is None or s.lease.deadline <= now):
                    del self._slots[k]
            slot = self._slots.setdefault(key, _Slot())
            slot.refs += 1
        try:
            with slot.lock:
                yield slot
        finally:
            with self._registry_lock:
                slot.refs -= 1
                if slot.refs == 0 and (slot.lease is None or slot.lease.deadline <= self._clock()):
                    del self._slots[key]

    @contextmanager
    def _document(self, workspace, database_name):
        # Caller owns authorization. These checks reject noncanonical targets
        # and unsafe database identities, not substitute for F02 permission.
        if (not isinstance(database_name, str) or not database_name
                or len(database_name) > 200 or database_name in (".", "..")
                or database_name.startswith(".")
                or any(c in database_name for c in "/\\\0\r\n")):
            raise LeaseError(422, "invalid_target", "无效的数据库文件名")
        try:
            path = Path(workspace)
            if not path.is_absolute() or path.resolve(strict=True) != path:
                raise ValueError("noncanonical workspace")
            fd = os.open(path, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0)
                         | getattr(os, "O_NOFOLLOW", 0))
        except (OSError, RuntimeError, TypeError, ValueError) as exc:
            raise LeaseError(422, "invalid_target", "工作目录不存在或不是已核验真实目录") from exc
        try:
            directory = os.fstat(fd)
            if not stat.S_ISDIR(directory.st_mode):
                raise LeaseError(422, "invalid_target", "工作目录无效")
            # Stable slot for a directory + caller's registered database name;
            # inode of the database is separately bound to each granted token.
            key = (*_identity(directory), database_name)
            with self._slot(key) as slot:
                try:
                    latest = path.stat(follow_symlinks=False)
                    info = os.stat(database_name, dir_fd=fd, follow_symlinks=False)
                except OSError as exc:
                    slot.lease = None
                    raise LeaseError(409, "target_changed", "数据库不存在或来源已变化") from exc
                if (_identity(latest) != _identity(directory)
                        or not stat.S_ISDIR(latest.st_mode)
                        or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1):
                    slot.lease = None
                    raise LeaseError(409, "target_changed", "数据库或工作目录身份无效")
                identity = _identity(info)
                if slot.lease and (slot.lease.identity != identity
                                   or slot.lease.deadline <= self._clock()):
                    slot.lease = None
                yield slot, identity, path / database_name
        finally:
            os.close(fd)

    def _remaining(self, lease):
        return max(0, math.ceil((lease.deadline - self._clock()) * 1000))

    @staticmethod
    def _require_owner(slot, session, token):
        lease = slot.lease
        if (lease is None or lease.session != session
                or not hmac.compare_digest(lease.token, token)):
            raise LeaseError(409, "lease_lost", "编辑权已失效或不属于当前会话")
        return lease

    def status(self, workspace, database_name) -> LeaseStatus:
        """No owner ID or token is disclosed by read-only status."""
        with self._document(workspace, database_name) as (slot, _, _path):
            return LeaseStatus(bool(slot.lease), self._remaining(slot.lease) if slot.lease else 0)

    def acquire(self, workspace, database_name, session) -> LeaseGrant:
        """Grant a new secret only if no valid lease exists; no force takeover."""
        _session(session)
        with self._document(workspace, database_name) as (slot, identity, _path):
            if slot.lease:
                raise LeaseError(409, "lease_busy", "当前文档已有编辑会话")
            lease = _Lease(session, secrets.token_urlsafe(32), identity, self._clock() + self._ttl)
            slot.lease = lease
            return LeaseGrant(lease.token, self._remaining(lease))

    def renew(self, workspace, database_name, session, token) -> LeaseStatus:
        """Heartbeat only with the current unexpired session/token pair."""
        _credential(session, token)
        with self._document(workspace, database_name) as (slot, _, _path):
            lease = self._require_owner(slot, session, token)
            lease.deadline = self._clock() + self._ttl
            return LeaseStatus(True, self._remaining(lease))

    def release(self, workspace, database_name, session, token) -> LeaseStatus:
        """Release only the exact owner. Caller must first save safely."""
        _credential(session, token)
        with self._document(workspace, database_name) as (slot, _, _path):
            self._require_owner(slot, session, token)
            slot.lease = None
            return LeaseStatus(False, 0)

    @contextmanager
    def write_guard(self, workspace, database_name, session, token):
        """Authorize AND serialize a complete transaction on the yielded path.

        Enter before any mutation; leave only after commit/rollback and close.
        Do not reenter lease methods for this document inside the guard.
        A successful transaction extends the lease, even if it ran beyond
        expiry. On exception the original expiry remains. Takeover/release
        cannot occur while the transaction holds the slot. External writers
        bypassing this API still require the existing business CAS protection.
        """
        _credential(session, token)
        with self._document(workspace, database_name) as (slot, identity, path):
            lease = self._require_owner(slot, session, token)
            yield path
            # If an external actor replaced the file during a write, do not
            # renew the old identity. Do not claim we rolled back a commit.
            try:
                info = path.stat(follow_symlinks=False)
                same = stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and _identity(info) == identity
            except OSError:
                same = False
            if same:
                lease.deadline = self._clock() + self._ttl
            else:
                slot.lease = None


DOCUMENT_EDIT_LEASES = DocumentEditLeases()
