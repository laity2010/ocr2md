"""WP08G actual HTTP cache tests, only an isolated copy of the original."""
import hashlib,os,shutil,sys,tempfile,threading,time,unittest,json
from pathlib import Path
from http.client import HTTPConnection
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from test_v2_pdf_range import server, v

class CacheTests(unittest.TestCase):
    def test_real_cache(self):
        book=Path(os.environ["V2_REAL_BOOK"])
        source=v.find_pdf_path(book)
        with source.open("rb") as f: before=hashlib.file_digest(f,"sha256").hexdigest()
        with tempfile.TemporaryDirectory(prefix="wp08g-http-") as d:
            root=Path(d);folder=root/"book";folder.mkdir()
            original=folder/"test.pdf";shutil.copyfile(source,original)
            cache=root/"cache"
            with patch.dict(os.environ,{"OCR2MD_V2_PDF_CACHE":str(cache)}):
                http=server(folder);thread=threading.Thread(target=http.serve_forever,daemon=True);thread.start()
                def req(method="HEAD",extra="&prepare=1",range_=None,cookie="fixture=allowed",workspace="/demo/books/wp17-pdf"):
                    c=HTTPConnection("127.0.0.1",http.server_port,timeout=65)
                    headers={"Cookie":cookie}
                    if range_:headers["Range"]=range_
                    try:
                        c.request(method,"/labs/lab-ocr-v2/api/mineru-base/pdf?workspace="+workspace+extra,headers=headers)
                        r=c.getresponse();return r.status,dict(r.getheaders()),r.read()
                    finally:c.close()
                try:
                    self.assertEqual(req(cookie="")[0],403)
                    self.assertEqual(req(workspace="/outside")[0],403)
                    self.assertFalse(cache.exists())
                    self.assertEqual(req("GET")[0],422)
                    t=time.monotonic()
                    with ThreadPoolExecutor(2) as pool:
                        replies=list(pool.map(lambda _:req(),range(2)))
                    for code,h,b in replies:
                        self.assertEqual((code,h.get("X-OCR2MD-PDF-Variant"),b),(200,"optimized",b""))
                    self.assertEqual(sorted(h["X-OCR2MD-PDF-Cache-Status"] for _,h,_ in replies),["created","hit"])
                    print("WP08G_COLD_CONCURRENT_MS",round((time.monotonic()-t)*1000),flush=True)
                    _,h,_=replies[0];version=h["X-OCR2MD-PDF-Version"];key=h["X-OCR2MD-PDF-Cache-Key"]
                    self.assertEqual(replies[1][1]["X-OCR2MD-PDF-Cache-Key"],key)
                    self.assertEqual(version,before)
                    artifact=next(cache.glob("*.pdf"));self.assertEqual(len(list(cache.glob("*.pdf"))),1)
                    self.assertTrue(artifact.name.startswith(before+"-"))
                    with artifact.open("rb") as f:self.assertEqual(hashlib.file_digest(f,"sha256").hexdigest(),key)
                    t=time.monotonic();code,h,_=req()
                    self.assertEqual((code,h["X-OCR2MD-PDF-Cache-Status"]),(200,"hit"))
                    print("WP08G_WARM_PREPARE_MS",round((time.monotonic()-t)*1000),flush=True)
                    extra="&version="+version+"&cache="+key
                    code,h,body=req("GET",extra,"bytes=0-65535")
                    self.assertEqual(code,206)
                    self.assertEqual(h["Content-Range"],f"bytes 0-65535/{artifact.stat().st_size}")
                    with artifact.open("rb") as f:self.assertEqual(body,f.read(65536))
                    self.assertEqual(req("GET",extra,"bytes=0-7",cookie="")[0],403)
                    self.assertEqual(req("GET",extra,"bytes=0-7",workspace="/outside")[0],403)
                    self.assertEqual(req("GET","&cache="+key,"bytes=0-7")[0],409)
                    self.assertEqual(req("GET","&version="+version+"&cache="+"0"*64,"bytes=0-7")[0],409)
                    self.assertEqual(req("GET",extra,"bytes=-0")[0],416)
                    # Metadata-only changes on original AND artifact do not
                    # invalidate the pinned content version. Change ctime via chmod.
                    old_stat=original.stat()
                    original.chmod(0o600)
                    if old_stat.st_mode==original.stat().st_mode:original.chmod(0o400)
                    self.assertNotEqual(old_stat.st_ctime_ns,original.stat().st_ctime_ns)
                    self.assertEqual(old_stat.st_mtime_ns,original.stat().st_mtime_ns)
                    os.utime(artifact,None)
                    self.assertEqual(req("GET",extra,"bytes=0-65535")[2],body)
                    self.assertEqual(req()[1]["X-OCR2MD-PDF-Cache-Status"],"hit")
                    # Migrate legacy stat-key record after a cold process/memo.
                    legacy=cache/("a"*64+".json")
                    (cache/(version+".json")).rename(legacy)
                    v.v2_pdf_cache._DIGESTS.clear()
                    code,h,_=req()
                    self.assertEqual((code,h["X-OCR2MD-PDF-Cache-Status"],h["X-OCR2MD-PDF-Cache-Key"]),(200,"migrated",key))
                    self.assertEqual(len(list(cache.glob("*.pdf"))),1)
                    with patch.object(v.v2_pdf_cache.hashlib,"file_digest",wraps=hashlib.file_digest) as digest:
                        for _ in range(8):self.assertEqual(req("GET",extra,"bytes=0-7")[0],206)
                        self.assertEqual(digest.call_count,0)
                    # Corrupt artifact; never serve its bytes. Reprepare repairs
                    # or generates an independently verified artifact.
                    with artifact.open("ab") as f:f.write(b"corrupt")
                    self.assertEqual(req("GET",extra,"bytes=0-7")[0],409)
                    code,h,_=req()
                    self.assertEqual((code,h["X-OCR2MD-PDF-Variant"],h["X-OCR2MD-PDF-Version"]),(200,"optimized",version))
                    new_key=h["X-OCR2MD-PDF-Cache-Key"]
                    self.assertEqual(req("GET","&version="+version+"&cache="+new_key,"bytes=0-7")[0],206)
                    original.chmod(0o600)
                    with original.open("rb") as f:self.assertEqual(hashlib.file_digest(f,"sha256").hexdigest(),before)
                    # Same size and mtime, changed content: must still reject.
                    stamp=original.stat()
                    with original.open("r+b") as f:
                        f.seek(20);data=f.read(1);f.seek(20);f.write(bytes([data[0]^1]))
                    os.utime(original,ns=(stamp.st_atime_ns,stamp.st_mtime_ns))
                    self.assertEqual(original.stat().st_size,stamp.st_size)
                    self.assertEqual(original.stat().st_mtime_ns,stamp.st_mtime_ns)
                    self.assertEqual(req("GET","&version="+version+"&cache="+new_key,"bytes=0-7")[0],409)
                    self.assertEqual(req("GET","&version="+version,"bytes=0-7")[0],409)
                    print("WP08H_METADATA_MIGRATION_REPAIR_CONTENT_PASS",flush=True)
                    original.write_bytes(b"%PDF-1.4\n%%EOF\n")
                    code,h,_=req();self.assertEqual((code,h["X-OCR2MD-PDF-Variant"]),(200,"original"))
                    self.assertNotIn("X-OCR2MD-PDF-Cache-Key",h)
                    self.assertEqual(req("GET","&version="+h["X-OCR2MD-PDF-Version"],"bytes=0-4")[2],b"%PDF-")
                finally:http.shutdown();http.server_close();thread.join()
        with source.open("rb") as f:self.assertEqual(hashlib.file_digest(f,"sha256").hexdigest(),before)

if __name__=="__main__":unittest.main()
