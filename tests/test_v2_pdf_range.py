"""WP08A: actual HTTP handler + isolated valid sparse PDF (not user data)."""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from contextlib import contextmanager
from http.client import HTTPConnection
import hashlib,json,sys,tempfile,threading,time,unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import v2_mineru_base as v

def create_pdf(path):
    # Valid 2-page PDF, xref at EOF, page 2 after an unused 80 MiB stream.
    # Sparse fixture avoids an 80 MiB allocation; PDF.js need not fetch it.
    offsets=[0]*10
    with path.open('wb') as f:
        f.write(b'%PDF-1.4\n')
        def obj(n,text):
            offsets[n]=f.tell();f.write(f'{n} 0 obj\n{text}\nendobj\n'.encode())
        def content(n,page):
            text=f'BT /F1 18 Tf 28 760 Td (Synthetic PDF page {page}) Tj ET'
            obj(n,f'<< /Length {len(text)} >>\nstream\n{text}\nendstream')
        obj(1,'<< /Type /Catalog /Pages 2 0 R >>')
        obj(2,'<< /Type /Pages /Count 2 /Kids [3 0 R 7 0 R] >>')
        obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>')
        content(4,1);obj(5,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
        offsets[6]=f.tell();size=80*1024*1024
        f.write(f'6 0 obj\n<< /Length {size} >>\nstream\n'.encode())
        f.seek(size,1);f.write(b'\nendstream\nendobj\n')
        obj(7,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 8 0 R >>')
        content(8,2)
        offsets[9]=f.tell();obj(9,'<< >>')
        xref=f.tell();f.write(b'xref\n0 10\n0000000000 65535 f \n')
        for offset in offsets[1:]:f.write(f'{offset:010d} 00000 n \n'.encode())
        f.write(f'trailer\n<< /Root 1 0 R /Size 10 >>\nstartxref\n{xref}\n%%EOF\n'.encode())

def server(folder,port=0):
    # Only fixture authorization is stubbed. Exact production HTTP handler and
    # bytes are used for both HTTP and Playwright tests; no live DB is touched.
    class Common:
        class WorkspaceIOError(Exception):pass
        class AccessError(Exception):
            code=403
        ALLOWED_ORIGINS=set()
        @staticmethod
        def authorized_roots(cookie):
            if cookie!='fixture=allowed':raise Common.AccessError('denied')
            return [folder]
        @staticmethod
        def checked_workspace(raw,roots):
            if raw!='/demo/books/wp17-pdf':raise Common.AccessError('denied')
            return folder
    stats=[]
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self,*args):pass
        def respond(self,code,body,content_type='text/plain',headers=None):
            if isinstance(body,str):body=body.encode()
            self.send_response(code);self.send_header('Content-Type',content_type)
            self.send_header('Content-Length',str(len(body)))
            for k,val in headers or []:self.send_header(k,val)
            self.end_headers()
            if self.command!='HEAD':self.wfile.write(body)
        def process(self):
            parsed=urlsplit(self.path)
            if parsed.path=='/fixture-stats':
                return self.respond(200,json.dumps(stats),'application/json')
            if parsed.path=='/labs/lab-ocr-v2/api/mineru-base/pdf':
                item={'range':self.headers.get('Range'),'batch':__import__('urllib.parse',fromlist=['parse_qs']).parse_qs(parsed.query).get('batch',[None])[0],'method':self.command,'bytes':0,'status':None}
                stats.append(item);self.pdf_stat=item
                original=self.wfile
                class Writer:
                    def write(_,data):
                        n=original.write(data)
                        # Body accounting only; header is written before mark.
                        if item['status'] is not None and item.get('headers_done'):
                            item['bytes']+=len(data)
                            if not item['range']:time.sleep(.001)
                        return n
                    def __getattr__(_,key):return getattr(original,key)
                self.wfile=Writer()
                try:v.handle(self,'pdf',parsed,Common)
                finally:self.wfile=original
                return
            if self.command not in ('GET','HEAD'):return self.respond(405,'denied')
            if not parsed.path.startswith('/labs/lab-ocr-v2/'):return self.respond(404,'not found')
            self.path=parsed.path.removeprefix('/labs/lab-ocr-v2')
            return super().do_GET() if self.command=='GET' else super().do_HEAD()
        def send_response(self,code,message=None):
            if urlsplit(self.path).path=='/labs/lab-ocr-v2/api/mineru-base/pdf':self.pdf_stat['status']=code
            return super().send_response(code,message)
        def end_headers(self):
            super().end_headers()
            if urlsplit(self.path).path=='/labs/lab-ocr-v2/api/mineru-base/pdf':self.pdf_stat['headers_done']=True
        def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(ROOT/'labs/lab-ocr-v2/dist'),**kwargs)
        do_GET=do_HEAD=do_POST=process
    http=ThreadingHTTPServer(('127.0.0.1',port),Handler);http.stats=stats
    return http

class RangeTests(unittest.TestCase):
    def test_real_http_range_and_authorization(self):
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d);path=folder/'large.pdf';create_pdf(path);size=path.stat().st_size
            self.assertGreater(size,64*1024*1024)
            with path.open('rb') as f:before=hashlib.file_digest(f,'sha256').hexdigest()
            http=server(folder);thread=threading.Thread(target=http.serve_forever,daemon=True);thread.start()
            def req(method='GET',range_=None,cookie='fixture=allowed',workspace='/demo/books/wp17-pdf',extra=''):
                c=HTTPConnection('127.0.0.1',http.server_port,timeout=10)
                headers={'Cookie':cookie}
                if range_ is not None:headers['Range']=range_
                c.request(method,'/labs/lab-ocr-v2/api/mineru-base/pdf?workspace='+workspace+extra,headers=headers)
                r=c.getresponse();result=(r.status,dict(r.getheaders()),r.read());c.close();return result
            try:
                code,h,body=req('HEAD')
                self.assertEqual((code,h['Content-Length'],h['Accept-Ranges'],body),(200,str(size),'bytes',b''))
                version=h['X-OCR2MD-PDF-Version']
                self.assertRegex(version,r'^[a-f0-9]{64}$')
                batch='&version='+version+'&batch=0-8,'+str(size-32)+'-'+str(size)
                code,h,body=req(extra=batch)
                with path.open('rb') as f:
                    first=f.read(8);f.seek(size-32);last=f.read(32)
                self.assertEqual((code,body,h['X-OCR2MD-PDF-Version'],h['X-OCR2MD-PDF-Ranges']),(200,first+last,version,'2'))
                self.assertEqual(req(extra=batch,cookie='')[0],403)
                self.assertEqual(req(extra=batch,workspace='/outside')[0],403)
                self.assertEqual(req('HEAD',extra=batch)[0],405)
                self.assertEqual(req(extra=batch,range_='bytes=0-7')[0],405)
                self.assertEqual(req(extra=batch.replace(version,'0'*64))[0],409)
                for bad in ('0-0','0-9,8-10','8-10,0-8',f'{size}-{size+1}'):
                    self.assertEqual(req(extra='&version='+version+'&batch='+bad)[0],416)
                self.assertEqual(req(extra='&version='+version+'&batch=0-1048577')[0],413)
                self.assertEqual(req(extra='&version='+version+'&batch='+','.join(f'{i}-{i+1}' for i in range(97)))[0],422)
                self.assertEqual(req(extra='&version='+version+'&batch=invalid')[0],422)

                code,h,body=req(range_='bytes=0-65535')
                self.assertEqual((code,h['Content-Range'],len(body)),(206,f'bytes 0-65535/{size}',65536))
                self.assertTrue(body.startswith(b'%PDF-'))
                with path.open('rb') as f:
                    f.seek(size-256);tail=f.read()
                for r in (f'bytes={size-256}-','bytes=-256',f'bytes={size-256}-{size+100}'):
                    code,h,body=req(range_=r);self.assertEqual((code,body),(206,tail))
                for r in ('bytes=999999999999-','bytes=3-2','bytes=0-1,4-5','bytes=-0','wrong'):
                    code,h,body=req(range_=r);self.assertEqual((code,h['Content-Range']),(416,f'bytes */{size}'))
                self.assertEqual(req(range_='bytes=0-1',cookie='')[0],403)
                self.assertEqual(req(range_='bytes=0-1',workspace='/outside')[0],403)
                self.assertEqual(req('POST')[0],405)
                with path.open('rb') as f:self.assertEqual(hashlib.file_digest(f,'sha256').hexdigest(),before)
                # Full streaming also works for small, valid PDFs.
                path.write_bytes(b'%PDF-1.4\n%%EOF\n')
                self.assertEqual(req()[2],path.read_bytes())
            finally:http.shutdown();http.server_close();thread.join()

if __name__=='__main__':
    if len(sys.argv)>1 and sys.argv[1]=='serve':
        with tempfile.TemporaryDirectory(prefix='wp08a-pdf-') as d:
            folder=Path(d);create_pdf(folder/'large.pdf')
            http=server(folder,int(sys.argv[2]));print('WP08A_FIXTURE_READY',flush=True)
            try:http.serve_forever()
            finally:http.server_close()
    else:unittest.main()
