"""V2 generated chapter storage, scoped to the verified book directory.
The source and boundary digest must agree with the clean CM6 snapshot.
No SQL or original media writes, no network downloads, no unmanaged overwrite.
"""
from datetime import datetime, timezone
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tempfile
import uuid
from urllib.parse import unquote, urlsplit
import v6_media

SCHEMA='ocr2md-v2-chapters/v1'
MAX_FILES=2000
MAX_MEDIA_BYTES=4*1024**3
MAX_MD_BYTES=8*1024**2
NAME=re.compile(r'[0-9]{1,6}-[\w-]{1,110}\.cmd\.chapter\.md')
IMAGE=re.compile(r'!\[[^\]\n]*\]\((?:<(?P<angle>[^<>\n]+)>|(?P<url>[^\s()|]+))(?:\|[1-9]\d{0,3}(?:x[1-9]\d{0,3})?)?(?:[ \t]+["\'][^"\']*["\'])?\)')
WIKI=re.compile(r'!\[\[(?P<wiki>[^\]\n|]+)(?:\|[^\]\n]+)?\]\]')
HTML=re.compile(r'<img\b[^>]*?\bsrc\s*=\s*(?:"(?P<double>[^"]+)"|\'(?P<single>[^\']+)\')',re.I)
BARE=re.compile(r'^( {0,3})(?P<bare>(?:https?://|(?:\./|\.\./)?media/)[^\s<>"\']+)[ \t]*$')
COMMENT=re.compile(r'<!--[\s\S]*?-->|<!--[\s\S]*\Z')
FENCE=re.compile(r'^ {0,3}(\x60{3,}|~{3,})(.*)$')
DIGEST=re.compile(r'[a-f0-9]{64}')

def sha(data):
    return hashlib.sha256(data).hexdigest()

def file_sha(path):
    digest=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):digest.update(chunk)
    return digest.hexdigest()

def safe_media_rel(value):
    if not isinstance(value,str) or '\\' in value or '\x00' in value:raise ValueError('媒体路径无效')
    parts=value.split('/')
    if not parts or any(not part or part in ('.','..') or part.startswith('.') for part in parts):
        raise ValueError('媒体路径无效：'+value[:100])
    return PurePosixPath(*parts).as_posix()

def inventory(root):
    if root.is_symlink():raise ValueError('原媒体目录不能是符号链接')
    if not root.exists():return {}
    if not root.is_dir():raise ValueError('原媒体目录不是文件夹')
    result={};total=0
    for folder,dirs,files in os.walk(root,followlinks=False):
        folder=Path(folder)
        dirs[:]=sorted(d for d in dirs if not d.startswith('.'))
        for d in dirs:
            if (folder/d).is_symlink():raise ValueError('原媒体目录含符号链接')
        for name in sorted(files):
            if name.startswith('.'):continue
            f=folder/name
            if f.is_symlink() or not f.is_file():raise ValueError('原媒体含非普通文件')
            key=safe_media_rel(f.relative_to(root).as_posix())
            total+=f.stat().st_size
            if len(result)>=MAX_FILES*10 or total>MAX_MEDIA_BYTES:raise ValueError('媒体总量超出导出上限')
            result[key]=f
    return result

def resolve_media(url,files):
    if url.startswith(('http://','https://')):
        try:
            parsed=v6_media.validate_url(url)
            ext=Path(parsed.path).suffix.lower()
            if ext not in v6_media.EXT:raise ValueError('不支持的远程图片类型')
            key=sha(url.encode())[:24]+ext
        except ValueError as exc:raise ValueError('图片无法离线导出：'+url[:120]) from exc
        if key not in files:raise ValueError('图片尚未下载，请先在媒体 View 下载：'+url[:120])
        return 'media/'+key
    match=re.fullmatch(r'(?:\./|\.\./)?media/(.+)',url)
    if not match:
        raise ValueError('图片不是当前工作目录的 media/ 路径：'+url[:120])
    key=safe_media_rel(unquote(match[1]))
    if key not in files:raise ValueError('缺少本地媒体：'+url[:120])
    return 'media/'+match[1]

def rewrite(content,files):
    masked=COMMENT.sub(lambda m:''.join('\n' if ch=='\n' else ' ' for ch in m[0]),content)
    edits=[];offset=0;fence=None
    for line in masked.split('\n'):
        mark=FENCE.match(line)
        if fence:
            if mark and mark[1][0]==fence[0] and len(mark[1])>=len(fence) and not mark[2].strip():fence=None
        elif mark:fence=mark[1]
        else:
            code=[m.span() for m in re.finditer(r'(\x60+)[^\x60\n]*\1',line)]
            matches=[]
            for pattern in (IMAGE,WIKI,HTML,BARE):matches.extend(pattern.finditer(line))
            for match in matches:
                key=next(k for k,v in match.groupdict().items() if v is not None)
                a,b=match.span(key)
                if any(a<end and b>start for start,end in code):continue
                url=match[key]
                if key=='bare' and url.startswith(('http://','https://')) and Path(urlsplit(url).path).suffix.lower() not in v6_media.EXT:continue
                if key=='wiki' and not re.match(r'(?:\./|\.\./)?media/|https?://',url):
                    if Path(url).suffix.lower() not in v6_media.EXT:continue
                target=resolve_media(url,files)
                if key=='bare':target='![](<'+target+'>)'
                if target!=url:edits.append((offset+a,offset+b,target))
        offset+=len(line)+1
    last=len(content)+1
    for a,b,value in sorted(set(edits),reverse=True):
        if b>last:raise ValueError('重叠媒体引用，无法安全导出')
        content=content[:a]+value+content[b:];last=a
    return content

def plan(snapshot,start,expected):
    if not isinstance(start,str) or not re.fullmatch(r'\d{1,5}',start):raise ValueError('章节起始编号无效')
    if not isinstance(expected,str) or not DIGEST.fullmatch(expected):raise ValueError('章节定界校验无效')
    node=os.environ.get('OCR2MD_NODE') or shutil.which('node',path=os.environ.get('PATH',os.defpath)+':/opt/homebrew/bin:/usr/local/bin')
    if not node:raise ValueError('章节定界运行环境不可用')
    raw={k:snapshot[k] for k in ('schema','markdown','segments','chapterStateSchema','chapterStates') if k in snapshot}
    try:
        proc=subprocess.run([node,str(Path(__file__).with_name('v2_chapter_export_plan.mjs'))],
          input=json.dumps({'snapshot':raw,'start':start},ensure_ascii=False),encoding='utf-8',
          capture_output=True,check=True,timeout=30)
        result=json.loads(proc.stdout)
    except (OSError,subprocess.SubprocessError,ValueError) as exc:raise ValueError('章节切分失败，请检查当前标题定界') from exc
    if result.get('boundariesSha256')!=expected:raise ValueError('章节定界已变化，请重新打开导出')
    entries=result.get('files')
    if not isinstance(entries,list) or not 1<=len(entries)<=MAX_FILES:raise ValueError('章节数量超出范围')
    names=set()
    for item in entries:
        if not NAME.fullmatch(item.get('name','')) or item['name'] in names or not item.get('content','').strip():
            raise ValueError('无效章节文件')
        names.add(item['name'])
    return entries

def prior_manifest(destination):
    if destination.is_symlink():raise ValueError('chapters/ 不能是符号链接')
    if not destination.exists():return None
    if not destination.is_dir():raise ValueError('chapters/ 不是文件夹')
    p=destination/'manifest.json'
    if not p.is_file() or p.is_symlink():raise ValueError('已有 chapters/ 不是本 V2 管理的导出目录，拒绝覆盖')
    try:m=json.loads(p.read_text('utf-8'))
    except (ValueError,OSError) as exc:raise ValueError('已有章节清单无效，拒绝覆盖') from exc
    if m.get('schema')!=SCHEMA:raise ValueError('已有 chapters/ 不是本 V2 管理的导出目录，拒绝覆盖')
    expected={'manifest.json'}
    for item in m.get('files',[])+m.get('media',[]):
        name=item.get('name','')
        if not (NAME.fullmatch(name) or name.startswith('media/') and safe_media_rel(name[6:])):raise ValueError('已有章节清单路径无效')
        path=destination/name
        if path.is_symlink() or not path.is_file() or any(parent.is_symlink() for parent in path.parents if parent!=destination and destination in parent.parents) or file_sha(path)!=item.get('sha256'):
            raise ValueError('已有章节文件或媒体已被修改，拒绝覆盖：'+name)
        expected.add(name)
    actual=set()
    for folder,dirs,files in os.walk(destination,followlinks=False):
        if any((Path(folder)/d).is_symlink() for d in dirs):raise ValueError('已有章节目录含符号链接')
        for f in files:actual.add((Path(folder)/f).relative_to(destination).as_posix())
    if actual!=expected:raise ValueError('已有章节目录含清单外文件，拒绝覆盖')
    return m

class ExportBusy(Exception):
    pass

@contextmanager
def export_guard(folder):
    # Lock the stable book directory inode, independent of the replaced
    # chapters directory and of the SQLite lease. No persistent lock file.
    fd=os.open(folder,os.O_RDONLY|os.O_DIRECTORY|getattr(os,'O_NOFOLLOW',0))
    try:
        try:fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise ExportBusy('当前书籍正在导出章节，请稍后重试') from error
        yield
    finally:os.close(fd)

def export(folder,snapshot,payload):
    folder=Path(folder)
    if payload.get('confirm')!='export-v2-chapters':raise ValueError('缺少章节导出确认')
    if payload.get('sourceSha256')!=snapshot.get('sha256') or snapshot.get('schema')!='v2-logical-md/v3':
        raise ValueError('当前 SQL 与已保存 CM6 正文不一致，请重新打开导出')
    entries=plan(snapshot,payload.get('start'),payload.get('boundariesSha256'))
    files=inventory(folder/'media')
    entries=[(x['name'],rewrite(x['content'],files).encode('utf-8')) for x in entries]
    if sum(len(b) for _,b in entries)>MAX_MD_BYTES:raise ValueError('章节文件总量超出上限')
    destination=folder/'chapters'
    previous=prior_manifest(destination)
    stage=Path(tempfile.mkdtemp(prefix='.v2-chapters-stage-',dir=folder))
    backup=folder/('.v2-chapters-previous-'+uuid.uuid4().hex)
    try:
        manifest={'schema':SCHEMA,'sourceSha256':snapshot['sha256'],
          'boundariesSha256':payload['boundariesSha256'],'start':payload['start'],
          'generatedAt':datetime.now(timezone.utc).isoformat(),'files':[],'media':[]}
        (stage/'media').mkdir()
        for name,data in entries:
            with (stage/name).open('xb') as out:
                out.write(data);out.flush();os.fsync(out.fileno())
            manifest['files'].append({'name':name,'bytes':len(data),'sha256':sha(data)})
        for key,source in sorted(files.items()):
            target=stage/'media'/key
            target.parent.mkdir(parents=True,exist_ok=True)
            before=file_sha(source)
            shutil.copyfile(source,target)
            if file_sha(target)!=before or file_sha(source)!=before:raise ValueError('原媒体在复制期间发生变化：'+key)
            manifest['media'].append({'name':'media/'+key,'bytes':target.stat().st_size,'sha256':before})
        (stage/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False),encoding='utf-8')
        if prior_manifest(destination)!=previous:raise ValueError('导出目录在操作期间发生变化')
        moved=False
        if destination.exists():os.replace(destination,backup);moved=True
        try:os.replace(stage,destination)
        except OSError:
            if moved:os.replace(backup,destination)
            raise
        if moved:shutil.rmtree(backup)
        return {'exported':True,'directory':'chapters/','chapterCount':len(entries),'mediaCount':len(files),
                'files':[item['name'] for item in manifest['files']]}
    finally:
        if stage.exists():shutil.rmtree(stage)
