"""WP08G: QPDF-only structural optimization of simple flat page trees.
No rasterization, no edits to original, no custom PDF parser.
Invoked with a private source snapshot and candidate output."""
import hashlib,json,sys
import pikepdf as p

def fingerprint(obj, stack=None):
    stack=set() if stack is None else stack
    if len(stack)>64: raise ValueError("deep object graph")
    indirect=getattr(obj,"is_indirect",False)
    identity=obj.objgen if indirect else None
    if identity in stack: raise ValueError("cyclic page resources")
    if identity: stack.add(identity)
    try:
        if isinstance(obj,p.Stream):
            return ["stream",hashlib.sha256(obj.read_raw_bytes()).hexdigest(),
                    [[str(k),fingerprint(v,stack)] for k,v in sorted(obj.items(),key=lambda kv:str(kv[0])) if str(k)!="/Length"]]
        if isinstance(obj,p.Dictionary):
            return ["dict",[[str(k),fingerprint(v,stack)] for k,v in sorted(obj.items(),key=lambda kv:str(kv[0]))]]
        if isinstance(obj,p.Array): return ["array",[fingerprint(v,stack) for v in obj]]
        return [type(obj).__name__,str(obj)]
    finally:
        if identity:stack.remove(identity)

def page_digest(page):
    obj=page.obj
    if obj.get("/Annots"):raise ValueError("annotated PDF not eligible")
    data=[[str(k),fingerprint(v)] for k,v in sorted(obj.items(),key=lambda kv:str(kv[0])) if str(k)!="/Parent"]
    return hashlib.sha256(json.dumps(data,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()

def optimize(src,dst):
    with p.Pdf.open(src) as pdf:
        if pdf.is_encrypted or any(k in pdf.Root for k in ("/AcroForm","/Perms","/StructTreeRoot")):return False
        root=pdf.Root.Pages
        pages=[pg.obj for pg in pdf.pages]
        if len(pages)<128 or len(root.Kids)!=len(pages) or any(x.Type!=p.Name.Page for x in root.Kids):return False
        if any(x.get("/MediaBox") is None or x.get("/Resources") is None for x in pages):return False
        before=[page_digest(pg) for pg in pdf.pages]
        groups=[]
        for i in range(0,len(pages),16):
            chunk=pages[i:i+16]
            node=pdf.make_indirect(p.Dictionary(Type=p.Name.Pages,Parent=root,Kids=p.Array(chunk),Count=len(chunk)))
            for page in chunk:page.Parent=node
            groups.append(node)
        root.Kids=p.Array(groups);root.Count=len(pages)
        pdf.save(dst,linearize=True,object_stream_mode=p.ObjectStreamMode.preserve,compress_streams=False,fix_metadata_version=False)
    with p.Pdf.open(dst) as pdf:
        if pdf.check_pdf_syntax() or [page_digest(pg) for pg in pdf.pages]!=before:raise ValueError("page integrity mismatch")
        if len(pdf.Root.Pages.Kids)!=len(groups):raise ValueError("tree mismatch")
    return True

if __name__=="__main__":
    try:
        print(json.dumps({"optimized":optimize(sys.argv[1],sys.argv[2])}))
    except Exception as error:
        print(json.dumps({"optimized":False,"reason":type(error).__name__}))
