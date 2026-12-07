"""WP08D real-book read-only HTTP fixture. Real V2 handler, fixture auth only."""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit,parse_qs
import json,sys,time,threading,os
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import v2_mineru_base as base
folder=Path(sys.argv[1]).resolve(strict=True)
assert (folder/base.DB_NAME).is_file()
stats=[]
lock=threading.Lock()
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
        if u.path=='/fixture-pdf-stats':
            with lock: data=json.dumps(stats)
            return self.respond(200,data)
        if u.path==prefix+'api/mineru-base/pdf':
            if self.command not in ('GET','HEAD'):return self.respond(403,'{"error":"read-only fixture"}')
            started=time.monotonic()
            if self.command=='GET' and os.environ.get('V2_PDF_RTT'):time.sleep(float(os.environ['V2_PDF_RTT']))
            item={'method':self.command,'range':self.headers.get('Range'),'query':parse_qs(u.query),'bytes':0,'headers':{},'status':None}
            self.pdf_stat=item
            with lock:stats.append(item)
            original=self.wfile
            class Writer:
                def write(_,data):
                    n=original.write(data)
                    if item.get('headers_done'):
                        with lock:item['bytes']+=n
                    return n
                def __getattr__(_,key):return getattr(original,key)
            self.wfile=Writer()
            try:return base.handle(self,'pdf',u,Common)
            finally:
                self.wfile=original
                with lock:item['ms']=round((time.monotonic()-started)*1000)
        if u.path.startswith(prefix+'api/mineru-base/'):
            if self.command not in ('GET','HEAD'):return self.respond(403,'{"error":"read-only fixture"}')
            return base.handle(self,u.path.split('/')[-1],u,Common)
        if self.command!='GET' or not u.path.startswith(prefix):return self.respond(404,'not found','text/plain')
        self.path=u.path[len(prefix)-1:];return super().do_GET()
    def send_response(self,code,*args):
        if hasattr(self,'pdf_stat'):self.pdf_stat['status']=code
        return super().send_response(code,*args)
    def send_header(self,key,value):
        if hasattr(self,'pdf_stat'):self.pdf_stat['headers'][key.lower()]=value
        return super().send_header(key,value)
    def end_headers(self):
        super().end_headers()
        if hasattr(self,'pdf_stat'):self.pdf_stat['headers_done']=True
    do_GET=do_HEAD=do_POST=process
server=ThreadingHTTPServer(('127.0.0.1',0),Web)
print(json.dumps({'port':server.server_port,'folder':str(folder)}),flush=True)
server.serve_forever()
