"""WP04E: dynamic Lab backend, mounted by the existing shared Gateway."""
from contextlib import closing
import hashlib
import http.client
import json
import os
import re
import sqlite3
import stat
import subprocess
from urllib.parse import urlencode, parse_qs

from .sentence_store import SentenceStore
from .sentence_initialize import prepare_sentence_rows
from .sentence_store import _mdlines, _offsets

DB_NAME = 'ocr2md.v2.sqlite'
MAX_SNAPSHOT = 32 * 1024 * 1024


class SentenceError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def read_public_snapshot(folder, cookie):
    """Use only the published V2 GET contract through the existing loopback gateway."""
    port = int(os.environ.get('OCR2MD_LABS_GATEWAY_PORT', '4414'))
    path = '/labs/lab-ocr-v2/api/mineru-base/markdown?' + urlencode({'workspace': str(folder)})
    with closing(http.client.HTTPConnection('127.0.0.1', port, timeout=20)) as conn:
        conn.request('GET', path, headers={'Cookie': cookie, 'Cache-Control': 'no-store'})
        response = conn.getresponse()
        if response.status != 200:
            raise SentenceError(response.status if response.status in (403,404,409) else 503,
                                'V2 已保存正文读取失败')
        raw = response.read(MAX_SNAPSHOT + 1)
    if len(raw) > MAX_SNAPSHOT:
        raise SentenceError(413, 'V2 快照超限')
    return json.loads(raw)


def snapshot_hash(snapshot):
    text = snapshot.get('markdown')
    if snapshot.get('schema') != 'v2-logical-md/v3' or not isinstance(text, str):
        raise SentenceError(409, '需要 V2 真实 LF 已保存正文')
    digest = hashlib.sha256(text.encode('utf-8')).hexdigest()
    if len(text.encode('utf-8')) > 8*1024*1024 or digest != snapshot.get('sha256'):
        raise SentenceError(409, 'V2 快照摘要或大小无效')
    return digest

def public_line_attributes(snapshot):
    """Validate V2 public physical line identity; never infer original type."""
    markdown=snapshot['markdown']
    lines=list(_mdlines(markdown))
    metadata=snapshot.get('mdLines')
    segments=snapshot.get('segments')
    if not isinstance(metadata,list) or len(metadata)!=len(lines) or not isinstance(segments,list):
        raise SentenceError(409,'V2 MDLine 原始类型元数据缺失或行数不符')
    digest=hashlib.sha256(json.dumps({'sha256':snapshot['sha256'],'mdLines':metadata},ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()
    if snapshot.get('mdlineSha256')!=digest:
        raise SentenceError(409,'V2 MDLine 属性摘要缺失或不符')
    offset=block_index=line_offset=0
    for number,((text,eol),m) in enumerate(zip(lines,metadata),1):
        text_to=offset+_offsets(text)[1]
        end=text_to+len(eol)
        while block_index<len(segments) and offset>=segments[block_index]['endUtf16']:
            block_index+=1
            line_offset=0
        if block_index>=len(segments):
            raise SentenceError(409,'V2 MDLine 无所属原始元素')
        b=segments[block_index]
        kind=m.get('type') if isinstance(m,dict) else None
        if (not isinstance(kind,str) or not kind or kind!=b['blockType'] or
            any(type(m.get(k)) is not int or m[k]!=v for k,v in {
                'source_line':number,'logical_id':b['logicalId'],'base_blockid':b['baseBlockId'],
                'line_offset':line_offset,'from':offset,'to':end,'textTo':text_to}.items()) or
            not b['startUtf16']<=offset<end<=b['endUtf16']):
            raise SentenceError(409,'V2 MDLine 原始类型或坐标不符')
        level=m.get('level')
        if (not kind.strip() or not isinstance(level,str) or not re.fullmatch(r'>*',level)
            or any(type(m.get(k)) is not int or m[k]!=b[k] for k in ('p','b','s'))
            or m.get('pbs')!=f"p{b['p']}b{b['b']}s{b['s']}"
            or m.get('line_type') not in ('title','text','blank') or 'title_level' not in m
            or (not (type(m['title_level']) is int and 1<=m['title_level']<=6) if m['line_type']=='title' else m['title_level'] is not None)):
            raise SentenceError(409,'V2 MDLine 结构属性缺失或无效')
        line_offset+=1
        offset=end
    return metadata

def public_line_types(snapshot):
    return [m['type'] for m in public_line_attributes(snapshot)]

def assert_inherited(rows, metadata):
    for r in rows:
        n=r['source_line']
        if type(n) is not int or not 1<=n<=len(metadata) or any(r[k]!=metadata[n-1][k] for k in ('type','level')):
            raise SentenceError(409,f'句表 MDLine 属性不一致：第 {n} 行；保留原表，请检查审阅州及句表来源')

def file_identity(path):
    try:
        st = path.lstat()
    except FileNotFoundError:
        raise SentenceError(409, '请先在 V2 初始化 SQLite') from None
    if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1:
        raise SentenceError(403, 'V2 SQLite 必须为独立普通文件')
    return st.st_dev, st.st_ino


def dispatch(folder, operation, expected_hash, reader, *, prepare=prepare_sentence_rows, changes=None, expected_mdline_hash=None):
    """Authorized runtime service. No upstream private row reads or writes."""
    path = folder / DB_NAME
    identity = file_identity(path)

    def verify_identity():
        if file_identity(path) != identity:
            raise SentenceError(409, 'SQLite 文件已切换，请重新打开工作目录')

    initial_attrs = None

    def current():
        verify_identity()
        snapshot = reader()
        if snapshot_hash(snapshot) != expected_hash:
            raise SentenceError(409, '上游 MDLine 已变化，请重新打开工作目录')
        attrs=public_line_attributes(snapshot)
        if expected_mdline_hash is not None and snapshot['mdlineSha256']!=expected_mdline_hash:
            raise SentenceError(409,'上游 MDLine 属性版本已变化，请重新打开工作目录')
        if initial_attrs is not None and attrs!=initial_attrs:
            raise SentenceError(409, '上游 MDLine 类型已变化，请重新打开工作目录')
        verify_identity()
        return snapshot

    snapshot = current()
    markdown = snapshot['markdown']
    initial_attrs=public_line_attributes(snapshot)
    initial_types=[m['type'] for m in initial_attrs]
    initial_levels=[m['level'] for m in initial_attrs]

    def response(state, rows):
        verify_identity()
        return {'state': state, 'source_document_hash': expected_hash, 'rows': rows, **({'mdlineSha256':expected_mdline_hash} if expected_mdline_hash is not None else {})}

    # mode=rw cannot silently create a new database. The V2 public read
    # verifies its own schema. The sentence connection uses only its own table.
    def connect():
        verify_identity()
        return sqlite3.connect(path.as_uri() + '?mode=rw', uri=True, timeout=10)

    if operation == 'save':
        with closing(connect()) as db:
            changed = SentenceStore(db).save_choices(markdown, changes, verify_source=current,line_types=initial_types,line_levels=initial_levels)
        return response('ready', changed)
    if operation == 'open':
        with closing(connect()) as db:
            store=SentenceStore(db)
            state, rows = store.inspect(markdown, verify_source=current)
            if state=='legacy':
                raise SentenceError(409,'旧句表需要显式迁移或初始化；普通加载不改写')
            if state=='ready':assert_inherited(rows,initial_attrs)
        if state != 'missing':
            return response(state, rows)
    elif operation != 'reinitialize':
        raise SentenceError(404, '未知句表操作')

    rows = prepare(snapshot)
    assert_inherited(rows,initial_attrs)
    with closing(connect()) as db:
        store = SentenceStore(db)
        if operation == 'reinitialize':
            store.replace_all(markdown, rows, verify_source=current)
        else:
            try:
                store.initialize(markdown, rows, verify_source=current)
            except ValueError as error:
                # Concurrent first open: never replace a table another open created.
                if str(error) != 'sentence table already exists; automatic initialization refused':
                    raise
                state, existing = store.inspect(markdown, verify_source=current)
                if state=='legacy':raise SentenceError(409,'旧句表需要显式迁移或初始化')
                if state=='ready':assert_inherited(existing,initial_attrs)
                return response(state, existing)
    return response('ready', rows)


def read_saved_sentences(folder, reader):
    """Public downstream snapshot. Never initialize, migrate, probe or save."""
    path=folder / DB_NAME
    identity=file_identity(path)
    snapshot=reader()
    digest=snapshot_hash(snapshot)
    attributes=public_line_attributes(snapshot)
    def verify():
        if file_identity(path)!=identity:
            raise SentenceError(409,'SQLite 文件已切换')
        current=reader()
        if snapshot_hash(current)!=digest or public_line_attributes(current)!=attributes:
            raise SentenceError(409,'上游已保存 MDLine 已变化，请重新读取')
        if file_identity(path)!=identity:
            raise SentenceError(409,'SQLite 文件已切换')
    with closing(sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=10)) as db:
        db.execute('PRAGMA query_only=ON')
        state,rows=SentenceStore(db).inspect(snapshot['markdown'],verify_source=verify)
        if state!='ready':
            raise SentenceError(409,'句表未初始化、已过期或需要在 Sentence 州迁移；只读读取不会修改它')
        assert_inherited(rows,attributes)
        verify()
    # Full record digest detects changed arbitration even with unchanged Markdown.
    payload=json.dumps(rows,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf-8')
    if len(payload)>MAX_SNAPSHOT:
        raise SentenceError(413,'句表快照超限')
    return {'schema':'ocr2md-sentence-snapshot/v1','source_document_hash':digest,
            'sentence_sha256':hashlib.sha256(payload).hexdigest(),'rows':rows,
            'mdlineSha256':snapshot['mdlineSha256'],'mdLines':attributes}


def handle(handler, operation, parsed, common):
    def respond(code, obj):
        handler.respond(code, json.dumps(obj, ensure_ascii=False), 'application/json; charset=utf-8')
    try:
        if common is None:
            raise SentenceError(503, 'Frame 授权服务不可用')
        if operation=='sentence/snapshot':
            if handler.command!='GET':
                raise SentenceError(405,'句表快照只允许 GET')
            origin=handler.headers.get('Origin')
            if origin and origin not in common.ALLOWED_ORIGINS:
                raise SentenceError(403,'拒绝未授权来源')
            query=parse_qs(parsed.query,keep_blank_values=True)
            if set(query)!={'workspace'} or len(query['workspace'])!=1:
                raise SentenceError(422,'只读快照请求字段不合法')
            cookie=handler.headers.get('Cookie','')
            folder=common.checked_workspace(query['workspace'][0],common.authorized_roots(cookie))
            respond(200,read_saved_sentences(folder,lambda:read_public_snapshot(folder,cookie)))
            return
        if operation not in ('sentence/open','sentence/reinitialize','sentence/save'):
            raise SentenceError(404, '未知分句接口')
        if handler.command != 'POST':
            raise SentenceError(405, '句表操作只允许 POST')
        if handler.headers.get('Origin') not in common.ALLOWED_ORIGINS:
            raise SentenceError(403, '拒绝未授权来源')
        if handler.headers.get('Transfer-Encoding'):
            raise SentenceError(400, '不支持 chunked 请求')
        try:
            size = int(handler.headers.get('Content-Length', '-1'))
        except ValueError:
            size = -1
        if not 2 <= size <= (2*1024*1024 if operation == 'sentence/save' else 8192):
            raise SentenceError(413, '请求体超限')
        raw = handler.rfile.read(size)
        if len(raw) != size:
            raise SentenceError(400, '请求体不完整')
        payload = json.loads(raw)
        op = operation.split('/')[-1]
        expected = {'workspace','source_document_hash','mdlineSha256'} | ({'confirm'} if op == 'reinitialize' else set())
        if op == 'save': expected.add('changes')
        if not isinstance(payload, dict) or set(payload) != expected:
            raise SentenceError(422, '句表请求字段不合法')
        digest = payload['source_document_hash']
        if not isinstance(digest, str) or not re.fullmatch('[0-9a-f]{64}', digest):
            raise SentenceError(422, '来源摘要无效')
        if op == 'reinitialize' and payload['confirm'] != 'reinitialize-sentence-table':
            raise SentenceError(422, '缺少重新初始化确认')
        mdline_digest=payload['mdlineSha256']
        if not isinstance(mdline_digest,str) or not re.fullmatch('[0-9a-f]{64}',mdline_digest):
            raise SentenceError(422,'MDLine 属性摘要无效')
        extra = {'expected_mdline_hash':mdline_digest}
        if op == 'save':
            changes = payload['changes']
            fields = {'source_line','source_line_hash','candidates_hash','previous_engine','adopted_engine'}
            if not isinstance(changes,list) or not 0 < len(changes) <= 4096:
                raise SentenceError(422,'无效保存批次')
            seen = set()
            for c in changes:
                if (not isinstance(c,dict) or set(c)!=fields or type(c['source_line']) is not int or
                    c['source_line']<1 or c['source_line'] in seen or
                    any(not isinstance(c[k],str) or not re.fullmatch('[0-9a-f]{64}',c[k])
                        for k in ('source_line_hash','candidates_hash')) or
                    any(c[k] not in (None,'intl','sentence-splitter','wink-nlp') for k in ('previous_engine','adopted_engine')) or
                    c['previous_engine']==c['adopted_engine']):
                    raise SentenceError(422,'无效仲裁变更')
                seen.add(c['source_line'])
            extra['changes'] = changes
        cookie = handler.headers.get('Cookie','')
        folder = common.checked_workspace(payload['workspace'], common.authorized_roots(cookie))
        common.probe(folder)
        respond(200, dispatch(folder, op, digest, lambda: read_public_snapshot(folder,cookie), **extra))
    except SentenceError as error:
        respond(error.code, {'error': str(error)})
    except (ValueError, TypeError, KeyError, UnicodeDecodeError):
        respond(409, {'error': '句表结构、来源或数据校验失败，未确认写入'})
    except (sqlite3.DatabaseError, subprocess.SubprocessError, http.client.HTTPException, OSError):
        respond(503, {'error': '句表操作未确认成功，请重新打开工作目录'})
    except Exception as error:
        # F02 AccessError/WorkspaceIOError retain their established safe error code.
        if type(error).__name__ in ('AccessError','WorkspaceIOError') and hasattr(error,'code'):
            respond(error.code, {'error': str(error)})
        else:
            raise
