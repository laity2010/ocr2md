"""WP08D real-book read-only HTTP fixture. Real V2 handler, fixture auth only."""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
import json,sys
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import v2_mineru_base as base
folder=Path(sys.argv[1]).resolve(strict=True)
assert (folder/base.DB_NAME).is_file()
class Common:
    class AccessError(Exception):
        code=403
    WorkspaceIOError=AccessError
    ALLOWED_ORIGINS=set()
    @staticmethod
    def authorized_roots(cookie):
        if cookie!='fixture=allowed':raise Common.AccessError('denied')
        return [folder]
    @staticmethod
    def checked_workspace(raw,roots):
        if raw!=str(folder):raise Common.AccessError('denied')
        return folder
class Web(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kw):
        super().__init__(*args,directory=str(ROOT/'labs/lab-ocr-v2/dist'),**kw)
    def log_message(self,*args):pass
    def respond(self,code,body,mime='application/json',headers=None):
        if isinstance(body,str):body=body.encode()
        self.send_response(code);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        for k,v in headers or []:self.send_header(k,v)
        self.end_headers()
        if self.command!='HEAD':self.wfile.write(body)
    def process(self):
        u=urlsplit(self.path);prefix='/labs/lab-ocr-v2/'
        if u.path.startswith('/labs/lab-frame/api/workspace-io/'):
            return self.respond(200,json.dumps({'allowedRoots':[str(folder)],'verified':True,'readable':True,'writable':True,'authorized':True}))
        if u.path.startswith(prefix+'api/mineru-base/'):
            if self.command not in ('GET','HEAD'):return self.respond(403,'{"error":"read-only fixture"}')
            return base.handle(self,u.path.split('/')[-1],u,Common)
        if self.command!='GET' or not u.path.startswith(prefix):return self.respond(404,'not found','text/plain')
        self.path=u.path[len(prefix)-1:];return super().do_GET()
    do_GET=do_HEAD=do_POST=process
server=ThreadingHTTPServer(('127.0.0.1',0),Web)
print(json.dumps({'port':server.server_port,'folder':str(folder)}),flush=True)
server.serve_forever()
