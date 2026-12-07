"""Private V2 optimized PDF cache. The original remains the sole evidence.
Callers MUST open the F02-authorized original before any cache access.
Preparation pins a source stat version and exact candidate digest; ranges never
generate, repair, or switch representations.
"""
import hashlib,json,os,stat,subprocess,sys,tempfile,threading
from pathlib import Path

MIN_BYTES=8*1024*1024
MAX_BYTES=512*1024*1024
MAX_CACHE=4*1024**3
_LOCK=threading.RLock()
REV="wp08g-qpdf16-v1"

def identity(stream):
    i=os.fstat(stream.fileno())
    return [i.st_dev,i.st_ino,i.st_size,i.st_mtime_ns,i.st_ctime_ns]

def root_dir():
    root=Path(os.environ.get("OCR2MD_V2_PDF_CACHE",str(Path.home()/".cache/ocr2md/lab-ocr-v2/pdf-cache-v1")))
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    i=root.lstat()
    if not stat.S_ISDIR(i.st_mode) or i.st_uid!=os.getuid() or i.st_mode&0o077:raise OSError("unsafe PDF cache directory")
    return root

def worker_python():
    default=Path.home()/".cache/ocr2md/lab-ocr-v2/pdf-tools-v1/bin/python"
    return Path(os.environ.get("OCR2MD_V2_PDF_PYTHON",str(default)))

def key_ok(s):
    return isinstance(s,str) and len(s)==64 and all(c in "0123456789abcdef" for c in s)

def safe_open(path):
    f=os.fdopen(os.open(path,os.O_RDONLY|getattr(os,"O_NOFOLLOW",0)),"rb")
    i=os.fstat(f.fileno())
    if not stat.S_ISREG(i.st_mode) or i.st_nlink!=1 or i.st_uid!=os.getuid() or i.st_mode&0o077:
        f.close();raise OSError("unsafe cache file")
    return f

def record(root,version):
    if not key_ok(version):raise ValueError("invalid source version")
    with safe_open(root/(version+".json")) as f:
        r=json.load(f)
    if r.get("revision")!=REV or not key_ok(r.get("source")) or not key_ok(r.get("cache")):raise ValueError("invalid cache record")
    return r

def open_cached(original,version,cache):
    root=root_dir()
    r=record(root,version)
    if r["cache"]!=cache or r["original"]!=identity(original):raise ValueError("stale PDF cache")
    f=safe_open(root/(r["source"]+"-"+cache+".pdf"))
    if identity(f)!=r["artifact"] or f.read(5)!=b"%PDF-":
        f.close();raise ValueError("changed PDF cache")
    f.seek(0)
    return f

def prepare(original,size,version):
    if not MIN_BYTES<=size<=MAX_BYTES:return None,"size"
    try:
        root=root_dir()
        with _LOCK:
            try:
                r=record(root,version)
                with open_cached(original,version,r["cache"]):pass
                return r["cache"],"hit"
            except (OSError,ValueError,KeyError):pass
            py=worker_python()
            if not py.is_file():return None,"optimizer-unavailable"
            if sum(p.stat().st_size for p in root.glob("*.pdf") if p.is_file())+size>MAX_CACHE:return None,"cache-limit"
            source_id=identity(original)
            with tempfile.TemporaryDirectory(prefix=".build-",dir=root) as temp:
                src=Path(temp)/"source.pdf";dst=Path(temp)/"optimized.pdf"
                h=hashlib.sha256()
                original.seek(0)
                with src.open("wb") as out:
                    while (chunk:=original.read(1024*1024)):
                        h.update(chunk);out.write(chunk)
                original.seek(0)
                if identity(original)!=source_id:raise ValueError("source changed")
                result=subprocess.run([str(py),str(Path(__file__).with_name("v2_pdf_optimize_worker.py")),str(src),str(dst)],capture_output=True,text=True,timeout=40,check=True)
                if not json.loads(result.stdout).get("optimized"):return None,"not-eligible"
                if identity(original)!=source_id:raise ValueError("source changed")
                with dst.open("rb") as f:cache=hashlib.file_digest(f,"sha256").hexdigest()
                source=h.hexdigest()
                artifact=root/(source+"-"+cache+".pdf")
                if dst.stat().st_size>MAX_BYTES or sum(p.stat().st_size for p in root.glob("*.pdf") if p.is_file())+dst.stat().st_size>MAX_CACHE:return None,"cache-limit"
                if not artifact.exists():
                    dst.chmod(0o600);os.replace(dst,artifact)
                with safe_open(artifact) as f:
                    if hashlib.file_digest(f,"sha256").hexdigest()!=cache:raise ValueError("cache digest mismatch")
                    r={"revision":REV,"source":source,"cache":cache,"original":source_id,"artifact":identity(f)}
                tmp=Path(temp)/"record.json";tmp.write_text(json.dumps(r));tmp.chmod(0o600)
                os.replace(tmp,root/(version+".json"))
                return cache,"created"
    except (OSError,ValueError,KeyError,subprocess.SubprocessError):return None,"optimizer-failed"
    finally:original.seek(0)
