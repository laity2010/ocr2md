"""WP09B2 real V2 HTTP handler, isolated databases and Frame lease singleton."""
import io,json,sys,tempfile,unittest
from pathlib import Path
from urllib.parse import urlencode,urlsplit
sys.path[:0]=[str(Path(__file__).resolve().parents[1]/'scripts'),str(Path(__file__).resolve().parents[2]/'lab-frame'/'scripts')]
from test_v2_owned_edit import prepare_owned_book,structure,load
from test_v2_media_paste import Common,Handler,PNG
from frame_edit_lease import DOCUMENT_EDIT_LEASES
import v2_mineru_base as base

A='isolated_session_a_123456'
B='isolated_session_b_123456'
LAN='https://lan.example.test'
WAN='https://wan.example.test'

def call(folder,op,*,session=A,token='',origin=LAN,method='POST',payload=None,cookie='fixture',body=None,mime='application/json'):
    common=Common(folder);common.ALLOWED_ORIGINS={LAN,WAN}
    q=urlencode({'workspace':str(folder)})
    if body is None:body=json.dumps({'workspace':str(folder),**(payload or {})}).encode()
    h=Handler(body,{'Cookie':cookie,'Origin':origin,'Content-Type':mime,'Content-Length':str(len(body)),
        'X-OCR2MD-Edit-Session':session,'X-OCR2MD-Edit-Token':token},method)
    base.handle(h,op,urlsplit('/'+op+'?'+q),common)
    return h.code,h.body

class LeaseHTTPTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.folder=Path(self.tmp.name).resolve();prepare_owned_book(self.folder)
    def get(self,op,**kw):return call(self.folder,op,**kw)
    def test_real_transport_and_mutations(self):
        f=self.folder;db=f/base.DB_NAME;before=db.read_bytes()
        self.assertEqual(self.get('edit-acquire',cookie='bad')[0],403)
        self.assertEqual(self.get('edit-acquire',origin='https://other.test')[0],403)
        self.assertEqual(self.get('markdown',method='GET')[0],200)
        self.assertEqual(self.get('edit-acquire',method='GET')[0],404)
        code,a=self.get('edit-acquire');self.assertEqual(code,200);t=a['token']
        self.assertEqual(self.get('edit-acquire',session=B,origin=WAN)[1]['reason'],'lease_busy')
        for op in ('md-commit','structure-commit','logical-rebuild','import','media-chunk'):
            code,r=self.get(op,session=B,origin=WAN);self.assertEqual(code,409,(op,r));self.assertEqual(r['reason'],'lease_lost')
        code,r=self.get('media-paste',session=B,origin=WAN,body=PNG,mime='image/png');self.assertEqual(code,409)
        self.assertEqual(db.read_bytes(),before);self.assertFalse((f/'media').exists())
        row=load(f)[0];old=row.markdown_text;after='LEASE TEST '+old
        payload={'confirm':'commit-v2-owned-md','expectedStructure':structure(f),'changes':[{'logicalId':row.logical_id,'before':old,'after':after}]}
        self.assertEqual(self.get('md-commit',token=t,payload=payload)[0],200)
        self.assertEqual(load(f)[0].markdown_text,after)
        self.assertEqual(self.get('media-paste',token=t,body=PNG,mime='image/png')[0],200)
        self.assertEqual(self.get('edit-renew',token=t,origin=WAN)[0],200)
        self.assertEqual(self.get('edit-release',token=t)[0],200)
        code,b=self.get('edit-acquire',session=B,origin=WAN);self.assertEqual(code,200)
        self.assertEqual(self.get('md-commit',token=t,payload=payload)[1]['reason'],'lease_lost')
        self.assertEqual(self.get('edit-release',session=B,token=b['token'],origin=WAN)[0],200)
        self.assertEqual(load(f)[0].markdown_text,after)
    def test_revision_is_read_only_and_matches_snapshot(self):
        f=self.folder;db=f/base.DB_NAME;before=db.read_bytes()
        self.assertEqual(self.get('revision',method='GET',cookie='bad')[0],403)
        self.assertEqual(self.get('revision')[0],405)
        code,initial=self.get('revision',method='GET');self.assertEqual(code,200)
        self.assertEqual(set(initial),{'revision'})
        self.assertRegex(initial['revision'],r'^[0-9a-f]{64}$')
        self.assertEqual(self.get('markdown',method='GET')[1]['revision'],initial['revision'])
        self.assertEqual(self.get('revision',method='GET',origin=WAN,session=B)[1],initial)
        self.assertEqual(db.read_bytes(),before)
        code,grant=self.get('edit-acquire');self.assertEqual(code,200);token=grant['token']
        row=load(f)[0]
        changes=[{'logicalId':row.logical_id,'before':row.markdown_text,'after':'REVISION '+row.markdown_text}]
        self.assertEqual(self.get('md-commit',token=token,payload={'confirm':'commit-v2-owned-md','expectedStructure':structure(f),'changes':changes})[0],200)
        latest=self.get('revision',method='GET',origin=WAN,session=B)[1]
        self.assertNotEqual(latest,initial)
        self.assertEqual(self.get('markdown',method='GET')[1]['revision'],latest['revision'])
        self.assertEqual(self.get('edit-release',token=token)[0],200)
    def test_missing_db_only_first_creation(self):
        f=self.folder
        (f/base.DB_NAME).unlink()
        self.assertEqual(self.get('edit-acquire')[0],409)
        code,result=self.get('import',payload={'confirm':'import-mineru-base'})
        self.assertEqual(code,200,result)
        self.assertTrue(result['created']);self.assertFalse(result['replaced'])
        self.assertEqual(self.get('import',payload={'confirm':'import-mineru-base'})[0],409)
        code,grant=self.get('edit-acquire')
        self.assertEqual(code,200)
        self.assertEqual(self.get('edit-release',token=grant['token'])[0],200)

def serve_fixture():
    from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
    from threading import Event
    import os
    with tempfile.TemporaryDirectory(prefix='wp09b-browser-') as tmp:
        folder=Path(tmp).resolve()
        real=os.environ.get('V2_REAL_EDIT_BOOK')
        if real:
            import sqlite3
            from contextlib import closing
            source=(Path(real)/base.DB_NAME).resolve(strict=True)
            with closing(sqlite3.connect(source.as_uri()+'?mode=ro',uri=True)) as original, closing(sqlite3.connect(folder/base.DB_NAME)) as copy:
                original.backup(copy)
            assert base.existing_markdown(folder)['schema']=='v2-logical-md/v3'
        else:prepare_owned_book(folder)
        common=Common(folder)
        def fixture_roots(cookie):
            return Common.authorized_roots(common,'fixture' if cookie=='fixture=allowed' else cookie)
        common.authorized_roots=fixture_roots
        class Web(SimpleHTTPRequestHandler):
            def log_message(self,*args):pass
            def __init__(self,*args,**kwargs):
                super().__init__(*args,directory=str(Path(__file__).resolve().parents[1]/'labs/lab-ocr-v2/dist'),**kwargs)
            def respond(self,code,body,mime='application/json',headers=None):
                if isinstance(body,str):body=body.encode()
                self.send_response(code);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control','no-store')
                for k,v in headers or []:self.send_header(k,v)
                self.end_headers()
                if self.command!='HEAD':self.wfile.write(body)
            def process(self):
                u=urlsplit(self.path)
                prefix='/labs/lab-ocr-v2/'
                if u.path.startswith('/labs/lab-frame/api/workspace-io/'):
                    op=u.path.split('/')[-1]
                    data={'allowedRoots':[str(folder)]} if op=='roots' else {'verified':True,'readable':True,'writable':True} if op=='probe' else {'authorized':True}
                    return self.respond(200,json.dumps(data))
                if u.path.startswith(prefix+'api/mineru-base/'):
                    return base.handle(self,u.path.split('/')[-1],u,common)
                if self.command!='GET' or not u.path.startswith(prefix):return self.respond(404,'not found','text/plain')
                self.path=u.path[len(prefix)-1:]
                return super().do_GET()
            do_GET=do_POST=do_HEAD=process
        server=ThreadingHTTPServer(('127.0.0.1',0),Web)
        port=server.server_port
        common.ALLOWED_ORIGINS={f'http://127.0.0.1:{port}',f'http://localhost:{port}'}
        # Isolated fixture auth only: each real browser has an independent cookie.
        print(json.dumps({'port':port,'folder':str(folder),'pageSizes':[] if real else base.existing_pdf_map(folder)['pageSizes']}),flush=True)
        server.serve_forever()

if __name__=='__main__':
    if '--serve' in sys.argv:serve_fixture()
    else:unittest.main()

