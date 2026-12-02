"""WP09B1 direct tests: disposable SQLite, no live users or HTTP credentials."""
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from contextlib import closing
from pathlib import Path
import os
import sqlite3
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from frame_edit_lease import DocumentEditLeases, LeaseError, DOCUMENT_EDIT_LEASES

DB = "book.sqlite"
A = "session_a_0123456789"
B = "session_b_0123456789"


class Clock:
    def __init__(self):
        self.now = 100.0

    def __call__(self):
        return self.now


class LeaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.book = self.root / "book"
        self.other = self.root / "other"
        for folder in (self.book, self.other):
            folder.mkdir()
            self.create(folder / DB)
        self.clock = Clock()
        self.m = DocumentEditLeases(ttl_seconds=10, clock=self.clock)

    @staticmethod
    def create(path):
        with closing(sqlite3.connect(path)) as db:
            db.execute("CREATE TABLE text (value TEXT)")
            db.execute("INSERT INTO text VALUES ('old')")
            db.commit()

    def value(self, folder=None):
        with closing(sqlite3.connect((folder or self.book) / DB)) as db:
            return db.execute("SELECT value FROM text").fetchone()[0]

    def expect(self, reason, call, *args):
        with self.assertRaises(LeaseError) as caught:
            call(*args)
        self.assertEqual(caught.exception.reason, reason)

    def test_shared_document_exclusive_and_status_private(self):
        original = (self.book / DB).read_bytes()
        self.assertFalse(self.m.status(self.book, DB).held)
        # Two independent browser sessions, irrespective of host/origin.
        a = self.m.acquire(self.book, DB, A)
        self.assertEqual(a.remaining_ms, 10000)
        self.assertTrue(self.m.status(self.book, DB).held)
        self.assertNotIn(a.token, repr(a))
        self.assertNotIn(a.token, repr(self.m.status(self.book, DB)))
        self.expect("lease_busy", self.m.acquire, self.book, DB, B)
        self.expect("lease_busy", self.m.acquire, self.book, DB, A)
        self.expect("lease_lost", self.m.renew, self.book, DB, B, a.token)
        self.expect("lease_lost", self.m.release, self.book, DB, B, a.token)
        self.assertFalse(self.m.release(self.book, DB, A, a.token).held)
        b = self.m.acquire(self.book, DB, B)
        self.assertNotEqual(a.token, b.token)
        self.expect("lease_lost", self.m.renew, self.book, DB, A, a.token)
        self.assertEqual((self.book / DB).read_bytes(), original)

    def test_renew_expiry_and_reacquire(self):
        a = self.m.acquire(self.book, DB, A)
        self.clock.now += 8
        self.assertEqual(self.m.status(self.book, DB).remaining_ms, 2000)
        self.assertEqual(self.m.renew(self.book, DB, A, a.token).remaining_ms, 10000)
        self.clock.now += 10
        self.assertFalse(self.m.status(self.book, DB).held)
        self.expect("lease_lost", self.m.renew, self.book, DB, A, a.token)
        b = self.m.acquire(self.book, DB, B)
        self.expect("lease_lost", self.m.release, self.book, DB, A, a.token)
        with self.assertRaises(LeaseError):
            with self.m.write_guard(self.book, DB, A, a.token):
                self.fail("expired writer entered transaction")
        with self.m.write_guard(self.book, DB, B, b.token):
            pass

    def test_simultaneous_acquire_has_exactly_one_winner(self):
        barrier = threading.Barrier(16)
        def try_acquire(i):
            barrier.wait(timeout=5)
            try:
                return self.m.acquire(self.book, DB, f"tab_session_{i:08d}")
            except LeaseError as e:
                return e.reason
        with ThreadPoolExecutor(max_workers=16) as pool:
            result = list(pool.map(try_acquire, range(16)))
        self.assertEqual(result.count("lease_busy"), 15)
        self.assertEqual(sum(not isinstance(x, str) for x in result), 1)

    def test_actual_commit_serializes_expiry_and_takeover(self):
        a = self.m.acquire(self.book, DB, A)
        entered, contender, finish = (threading.Event() for _ in range(3))
        def write():
            with self.m.write_guard(self.book, DB, A, a.token) as path:
                with closing(sqlite3.connect(path)) as db:
                    db.execute("UPDATE text SET value='committed'")
                    entered.set()
                    if not finish.wait(5):
                        raise AssertionError("writer not released")
                    db.commit()
        def acquire_b():
            contender.set()
            return self.m.acquire(self.book, DB, B)
        with ThreadPoolExecutor(max_workers=2) as pool:
            writer = pool.submit(write)
            try:
                self.assertTrue(entered.wait(5))
                self.clock.now += 20
                waiting = pool.submit(acquire_b)
                self.assertTrue(contender.wait(5))
                with self.assertRaises(TimeoutError):
                    waiting.result(timeout=.1)
                self.assertEqual(self.value(), "old")
            finally:
                finish.set()
            writer.result(timeout=5)
            with self.assertRaises(LeaseError) as caught:
                waiting.result(timeout=5)
            self.assertEqual(caught.exception.reason, "lease_busy")
        self.assertEqual(self.value(), "committed")
        self.m.release(self.book, DB, A, a.token)
        b = self.m.acquire(self.book, DB, B)
        with self.m.write_guard(self.book, DB, B, b.token) as path:
            with closing(sqlite3.connect(path)) as db:
                db.execute("UPDATE text SET value='new owner'")
                db.commit()
        self.assertEqual(self.value(), "new owner")

    def test_failed_transaction_rolls_back_and_does_not_extend_expired_lease(self):
        a = self.m.acquire(self.book, DB, A)
        with self.assertRaisesRegex(ValueError, "rollback"):
            with self.m.write_guard(self.book, DB, A, a.token) as path:
                with closing(sqlite3.connect(path)) as db, db:
                    db.execute("UPDATE text SET value='bad'")
                    self.clock.now += 20
                    raise ValueError("rollback")
        self.assertEqual(self.value(), "old")
        self.assertFalse(self.m.status(self.book, DB).held)
        self.m.acquire(self.book, DB, B)

    def test_different_documents_and_guard_scope(self):
        a = self.m.acquire(self.book, DB, A)
        b = self.m.acquire(self.other, DB, B)
        with self.assertRaises(LeaseError):
            with self.m.write_guard(self.other, DB, A, a.token):
                self.fail("wrong document")
        def other_write():
            with self.m.write_guard(self.other, DB, B, b.token) as path:
                with closing(sqlite3.connect(path)) as db:
                    db.execute("UPDATE text SET value='parallel'")
                    db.commit()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with self.m.write_guard(self.book, DB, A, a.token):
                pool.submit(other_write).result(timeout=5)
        self.assertEqual(self.value(self.other), "parallel")
        self.assertEqual(self.value(), "old")

    def test_database_replacement_invalidates_existing_token(self):
        a = self.m.acquire(self.book, DB, A)
        replacement = self.book / "new.sqlite"
        self.create(replacement)
        os.replace(replacement, self.book / DB)
        self.expect("lease_lost", self.m.renew, self.book, DB, A, a.token)
        self.m.acquire(self.book, DB, B)

    def test_missing_and_unsafe_targets_are_not_created_or_followed(self):
        path = self.book / DB
        self.expect("invalid_target", self.m.acquire, self.book, "../book.sqlite", A)
        self.expect("invalid_target", self.m.acquire, self.book, "a/b.sqlite", A)
        self.expect("invalid_target", self.m.acquire, Path("book"), DB, A)
        self.expect("target_changed", self.m.acquire, self.book, "missing.sqlite", A)
        self.assertFalse((self.book / "missing.sqlite").exists())
        alias = self.root / "alias"
        alias.symlink_to(self.book, target_is_directory=True)
        self.expect("invalid_target", self.m.acquire, alias, DB, A)
        linked = self.other / "linked.sqlite"
        linked.symlink_to(path)
        self.expect("target_changed", self.m.acquire, self.other, linked.name, A)
        linked.unlink()
        os.link(path, linked)
        self.expect("target_changed", self.m.acquire, self.other, linked.name, A)
        self.expect("target_changed", self.m.acquire, self.book, DB, A)

    def test_bad_credentials_and_restart_fail_closed(self):
        self.expect("invalid_session", self.m.acquire, self.book, DB, "bad")
        a = self.m.acquire(self.book, DB, A)
        self.expect("lease_lost", self.m.renew, self.book, DB, A, "bad")
        self.expect("lease_lost", self.m.renew, self.book, DB, A, "z" * 43)
        restarted = DocumentEditLeases(clock=self.clock)
        self.expect("lease_lost", restarted.renew, self.book, DB, A, a.token)
        b = restarted.acquire(self.book, DB, A)
        self.assertNotEqual(a.token, b.token)
        self.expect("lease_lost", restarted.renew, self.book, DB, A, a.token)

    def test_expired_idle_slots_are_reclaimed_without_user_files(self):
        self.m.acquire(self.book, DB, A)
        self.clock.now += 11
        self.m.acquire(self.other, DB, B)
        self.assertEqual(len(self.m._slots), 1)
        self.assertEqual(sorted(p.name for p in self.book.iterdir()), [DB])

    def test_canonical_module_singleton(self):
        import frame_edit_lease
        self.assertIs(DOCUMENT_EDIT_LEASES, frame_edit_lease.DOCUMENT_EDIT_LEASES)


if __name__ == "__main__":
    unittest.main()
