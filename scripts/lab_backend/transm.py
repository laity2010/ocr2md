"""Independent AI results and explicit adoption transactions in the owned table."""
from collections import Counter
from contextlib import closing
import base64
import hashlib
import json
import re
import sqlite3

from . import DB_NAME, TranslationError, identity, input_bytes
from .contract import canonical, sha
from .refill import refill

SCHEMA='ocr2md-transm/v1'
AI_ID=re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]{0,63}\Z')
KEY=('source_line','sentence_index','fingerprint','AI_ID','target_language')
FIELDS=KEY+('corrected','translated','task_id','result_sha256')
DDL="""CREATE TABLE transm (
 source_line INTEGER NOT NULL,
 sentence_index INTEGER NOT NULL,
 fingerprint TEXT NOT NULL,
 AI_ID TEXT NOT NULL,
 target_language TEXT NOT NULL,
 corrected TEXT NOT NULL,
 translated TEXT NOT NULL,
 task_id TEXT NOT NULL,
 result_sha256 TEXT NOT NULL,
 PRIMARY KEY(source_line,sentence_index,fingerprint,AI_ID,target_language)
)"""
FLAGS=('adopted_corrected','adopted_translated')
ALL_FIELDS=FIELDS+FLAGS
FLAG_COLUMNS=tuple(f'{f} INTEGER NOT NULL DEFAULT 0 CHECK({f} IN (0,1))' for f in FLAGS)
DDL_FLAGS=DDL.replace('result_sha256 TEXT NOT NULL,','result_sha256 TEXT NOT NULL, '+', '.join(FLAG_COLUMNS)+',')
INSERT='INSERT INTO transm ('+','.join(FIELDS)+') VALUES ('+','.join('?' for _ in FIELDS)+')'
UPDATE=('UPDATE transm SET '+','.join(k+'=?' for k in FIELDS[len(KEY):])+
        ' WHERE '+' AND '.join(k+'=?' for k in KEY))
MAX_TOTAL=64*1024*1024
MAX_FILES=100

def validate_mdline_attributes(table):
    # Validate the upstream manifest against the same RAW, never classify it.
    rows=table['rows'];attrs=table.get('mdLines')
    markdown=''.join(r['raw'] for r in rows)
    if sha(markdown)!=table.get('source_document_hash') or not isinstance(attrs,list) or sha(canonical({'sha256':table['source_document_hash'],'mdLines':attrs}))!=table.get('mdlineSha256'):
        raise TranslationError(409,'MDLine 原文或属性摘要缺失、不符')
    parts=markdown.split('\n')
    lines=[t+'\n' for t in parts[:-1]]+([parts[-1]] if parts[-1] else [])
    def u16(t):return len(t.encode('utf-16-le'))//2
    if len(attrs)!=len(lines):raise TranslationError(409,'MDLine 属性覆盖不完整')
    cursor=0
    for number,(raw,m) in enumerate(zip(lines,attrs),1):
        text=raw[:-1] if raw.endswith('\n') else raw
        end=cursor+u16(raw)
        if not (isinstance(m,dict) and all(type(m.get(k)) is int and m[k]>=0 for k in ('logical_id','base_blockid','line_offset','p','b','s')) and m['logical_id']>0 and m['base_blockid']>0
                and m.get('source_line')==number and m.get('from')==cursor and m.get('to')==end and m.get('textTo')==cursor+u16(text)
                and m.get('pbs')==f"p{m['p']}b{m['b']}s{m['s']}"
                and isinstance(m.get('type'),str) and m['type'].strip() and isinstance(m.get('level'),str) and re.fullmatch(r'>*',m['level'])
                and m.get('line_type') in ('title','text','blank') and 'title_level' in m
                and (type(m['title_level']) is int and 1<=m['title_level']<=6 if m['line_type']=='title' else m['title_level'] is None)):
            raise TranslationError(409,'MDLine 属性或物理坐标无效')
        cursor=end
    for r in rows:
        n=r.get('source_line')
        if not (type(n) is int and 1<=n<=len(attrs) and all(r.get(k)==attrs[n-1][k] for k in ('type','level')) and r.get('source_line_hash')==sha(lines[n-1])):
            raise TranslationError(409,'原句与所属 MDLine 属性或身份不一致')
    return attrs

def source_index(table):
    """Fingerprint excludes whole-document identity but includes entire MDLine,
    RAW, boundaries and actual protected values, not only masked text."""
    if table.get('state')!='ready':raise TranslationError(409,'请先初始化并核验当前译句表')
    validate_mdline_attributes(table)
    groups={}
    for row in table['rows']:groups.setdefault(row['source_line'],[]).append(row)
    result={}
    for line,rows in groups.items():
        context=sha(canonical([{k:r[k] for k in ('sentence_index','raw','text','protected','translatable','policy','type','level')} for r in rows]))
        for r in rows:
            if r['translatable']:
                fp=sha(canonical({'schema':SCHEMA,'mdline':context,'sentence_index':r['sentence_index']}))
                result[(line,r['sentence_index'])]=(r,fp)
    return result

def strict_json(data):
    def pairs(items):
        obj={}
        for k,v in items:
            if k in obj:raise ValueError('JSON 含重复字段')
            obj[k]=v
        return obj
    def invalid(_):raise ValueError('JSON 含非法数值')
    return json.loads(data.decode('utf-8-sig'),object_pairs_hook=pairs,parse_constant=invalid)

def checked_file(folder,relative,common):
    stored=common.read_file(folder,relative)
    data=base64.b64decode(stored['contentBase64'],validate=True)
    digest=hashlib.sha256(data).hexdigest()
    if stored['size']!=len(data) or stored['sha256']!=digest:raise ValueError('文件读取摘要不一致')
    return data,digest

def validate_text(text,row):
    if not isinstance(text,str) or not text.strip():raise ValueError('校正或翻译内容为空')
    text.encode('utf-8') # reject lone surrogate
    refill(text,row['raw'],row['protected'])
    token=r'⟦P_*[0-9]+⟧'
    if Counter(re.findall(token,text))!=Counter(re.findall(token,row['text'])):
        raise ValueError('占位符集合不一致')

def checked_results(doc,filename,task,index,digest):
    if not isinstance(doc,dict) or set(doc)!={'schema','task_id','source_sha256','sentence_sha256','target_language','AI_ID','results'}:
        raise ValueError('答卷字段不符合任务协议')
    for key in ('schema','task_id','source_sha256','sentence_sha256','target_language'):
        if doc[key]!=task[key]:raise ValueError('答卷任务身份不匹配当前 sentences.json')
    ai=doc['AI_ID']
    if not isinstance(ai,str) or not AI_ID.fullmatch(ai) or ai.casefold()=='sentences' or filename!=ai+'.json':
        raise ValueError('AI_ID 与文件名不一致或非法')
    if not isinstance(doc['results'],list) or not doc['results']:raise ValueError('没有已完成句子')
    result=[];seen=set()
    for item in doc['results']:
        if not isinstance(item,dict) or set(item)!={'source_line','sentence_index','corrected','translated'}:
            raise ValueError('答卷句字段不符合协议')
        key=(item['source_line'],item['sentence_index'])
        if any(type(x) is not int for x in key) or key not in index or key in seen:
            raise ValueError('句身份重复、越界或不可翻译')
        seen.add(key);row,fp=index[key]
        for k in ('corrected','translated'):validate_text(item[k],row)
        result.append((*key,fp,ai,task['target_language'],item['corrected'],item['translated'],task['task_id'],digest))
    return result

def scan(folder,table,common):
    task=strict_json(input_bytes(table));index=source_index(table)
    try:
        source,digest=checked_file(folder,'trans/sentences.json',common)
        if canonical(strict_json(source))!=canonical(task):raise ValueError('sentences.json 不属于当前译句表')
    except (OSError,ValueError,TypeError,KeyError,RecursionError) as e:
        raise TranslationError(409,'缺少或无法核验当前 trans/sentences.json：'+str(e)) from e
    listing=common.list_files(folder,'trans')
    if listing['truncated']:raise TranslationError(413,'trans 文件列表超限，拒绝不完整扫描')
    names=[x for x in listing['entries'] if x['kind']=='file' and x['name'].endswith('.json') and x['name']!='sentences.json']
    if len(names)>MAX_FILES or sum(x['size'] for x in names)+len(source)>MAX_TOTAL:
        raise TranslationError(413,'校译答卷文件数量或总大小超限')
    files=[];records=[];size=len(source);claimed=set()
    for item in names:
        name=item['name'];entry={'file':name,'state':'rejected','sha256':None,'count':0}
        try:
            data,filehash=checked_file(folder,'trans/'+name,common)
            size+=len(data)
            if size>MAX_TOTAL:raise TranslationError(413,'校译答卷读取总大小超限')
            entry['sha256']=filehash
            rows=checked_results(strict_json(data),name,task,index,filehash)
            ai=rows[0][3]
            if ai.casefold() in claimed:raise ValueError('重复 AI_ID（忽略大小写）')
            claimed.add(ai.casefold());records.extend(rows)
            entry.update(state='valid',AI_ID=ai,count=len(rows))
        except TranslationError:raise
        except (OSError,ValueError,TypeError,KeyError,RecursionError) as e:entry['error']=str(e)
        except Exception as e:
            if type(e).__name__!='WorkspaceIOError':raise
            entry['error']=str(e)
        files.append(entry)
    return task,index,digest,files,records

def authorize(db,write=False,migrate=False,adoption=False):
    def check(action,a,b,dbname,source):
        if source is not None:return sqlite3.SQLITE_DENY
        if action in (sqlite3.SQLITE_SELECT,sqlite3.SQLITE_TRANSACTION):return sqlite3.SQLITE_OK
        if action==sqlite3.SQLITE_READ and dbname=='main' and a in ('transm','sqlite_master','sqlite_schema'):return sqlite3.SQLITE_OK
        if migrate:
            if action==sqlite3.SQLITE_ALTER_TABLE and (a,b)==('main','transm'):return sqlite3.SQLITE_OK
            if action==sqlite3.SQLITE_FUNCTION and b in ('printf','substr','length','glob'):return sqlite3.SQLITE_OK
            if action==sqlite3.SQLITE_READ and dbname=='main' and a=='pragma_quick_check':return sqlite3.SQLITE_OK
            if action==sqlite3.SQLITE_PRAGMA and (a,b,dbname)==('quick_check','transm','main'):return sqlite3.SQLITE_OK
            if action==sqlite3.SQLITE_UPDATE and (a,b,dbname)==('sqlite_master','sql','main'):return sqlite3.SQLITE_OK
        if adoption and action==sqlite3.SQLITE_UPDATE and dbname=='main' and a=='transm' and b in FLAGS:return sqlite3.SQLITE_OK
        if write and dbname=='main':
            if action in (sqlite3.SQLITE_INSERT,sqlite3.SQLITE_UPDATE) and a in ('transm','sqlite_master','sqlite_schema'):return sqlite3.SQLITE_OK
            if action==sqlite3.SQLITE_CREATE_TABLE and a=='transm':return sqlite3.SQLITE_OK
            if action==sqlite3.SQLITE_CREATE_INDEX and a=='sqlite_autoindex_transm_1' and b=='transm':return sqlite3.SQLITE_OK
        return sqlite3.SQLITE_DENY
    db.set_authorizer(check)

def stored_rows(db):
    catalog=db.execute('SELECT type,name,tbl_name,sql FROM main.sqlite_master').fetchall()
    owned=[r for r in catalog if r[1].casefold()=='transm']
    if any(r[0]=='trigger' and r[2].casefold()=='transm' for r in catalog):
        raise TranslationError(409,'transm 含未知触发器，拒绝导入')
    if not owned:return False,[]
    if owned not in ([('table','transm','transm',DDL)],[('table','transm','transm',DDL_FLAGS)]):
        raise TranslationError(409,'transm 表结构不兼容，保留原表')
    flagged=owned[0][3]==DDL_FLAGS
    rows=db.execute('SELECT '+','.join(ALL_FIELDS if flagged else FIELDS)+' FROM transm ORDER BY '+','.join(KEY)).fetchall()
    if not flagged:rows=[(*r,0,0) for r in rows]
    seen=set()
    for row in rows:
        for i,flag in enumerate(row[len(FIELDS):]):
            if type(flag) is not int or flag not in (0,1):raise TranslationError(409,'采用标记无效')
            group=(*row[:3],row[4],i)
            if flag:
                if group in seen:raise TranslationError(409,'同句采用标记冲突')
                seen.add(group)
    return True,rows

def flags_exist(db):
    return db.execute("SELECT sql FROM main.sqlite_master WHERE name='transm'").fetchone()==(DDL_FLAGS,)

def adoption_revision(task_id,stored):
    return sha(canonical({'task_id':task_id,'stored':stored}))

def migrate_flags(db):
    # Only exact legacy schema has reached here, no trigger accepted.
    authorize(db,migrate=True)
    try:
        for column in FLAG_COLUMNS:db.execute('ALTER TABLE transm ADD COLUMN '+column)
    finally:authorize(db,adoption=True)
    if not flags_exist(db):raise TranslationError(409,'采用字段迁移结构不符')


def plan(folder,table,common,mode,exists,stored):
    if mode not in ('full','incremental'):raise TranslationError(422,'未知导入模式')
    task,index,input_sha,files,candidates=scan(folder,table,common)
    old={r[:len(KEY)]:r for r in stored}
    historical={(r[0],r[1],r[3],r[4]) for r in stored}
    actions=[];counts=Counter()
    by_file={f['AI_ID']:f for f in files if f['state']=='valid'}
    for f in by_file.values():f.update(inserted=0,updated=0,skipped=0,changed_fingerprint=0)
    for row in candidates:
        prior=old.get(row[:len(KEY)])
        if prior is None:
            action='inserted'
            if (row[0],row[1],row[3],row[4]) in historical:
                counts['changed_fingerprint']+=1;by_file[row[3]]['changed_fingerprint']+=1
        elif mode=='full' and row!=prior[:len(FIELDS)]:action='updated'
        elif not prior[len(KEY)].strip() or not prior[len(KEY)+1].strip():action='updated'
        else:action='skipped'
        counts[action]+=1;by_file[row[3]][action]+=1
        if action!='skipped':actions.append((action,row))
    # Match exactly the current-row identity used by load_results. A task
    # can reuse unchanged fingerprints from older document-wide task IDs.
    # Historical fingerprints/languages are never reset.
    resets=[r[:len(KEY)] for r in stored
            if mode=='full' and r[4]==task['target_language']
            and r[:2] in index and r[2]==index[r[:2]][1]
            and any(r[len(FIELDS):])]
    reset_adoptions=sum(sum(old[key][len(FIELDS):]) for key in resets)
    token=sha(canonical({'mode':mode,'task_id':task['task_id'],'input_sha256':input_sha,'files':files,'stored':stored,'exists':exists}))
    report={'schema':SCHEMA,'mode':mode,'task_id':task['task_id'],'plan_sha256':token,'table_exists':exists,
            'files':files,'inserted':counts['inserted'],'updated':counts['updated'],'skipped':counts['skipped'],
            'changed_fingerprint':counts['changed_fingerprint'],'rejected_files':sum(f['state']=='rejected' for f in files),
            'reset_adoptions':reset_adoptions}
    return report,actions,resets

def import_results(folder,reader,common,mode,expected_plan=None):
    """Preview is read-only. Apply repeats the plan under a reserved lock."""
    path=folder/DB_NAME;ident=identity(path);writing=expected_plan is not None
    with closing(sqlite3.connect(path.as_uri()+('?mode=rw' if writing else '?mode=ro'),uri=True,timeout=10)) as db:
        authorize(db,writing);db.execute('BEGIN IMMEDIATE' if writing else 'BEGIN')
        try:
            exists,stored=stored_rows(db)
            table=reader()
            report,actions,resets=plan(folder,table,common,mode,exists,stored)
            if writing:
                if report['plan_sha256']!=expected_plan:raise TranslationError(409,'导入预检已变化，请重新扫描；未写入')
                if actions or resets:
                    if not exists:db.execute(DDL_FLAGS)
                    flagged=flags_exist(db)
                    wanted={r[:len(KEY)]:r for r in stored}
                    for action,row in actions:
                        key=row[:len(KEY)];prior=wanted.get(key)
                        flags=tuple(prior[len(FIELDS)+i] if prior and prior[len(KEY)+i]==row[len(KEY)+i] else 0 for i in range(2))
                        if action=='inserted':db.execute(INSERT,row)
                        else:
                            db.execute(UPDATE,row[len(KEY):]+key)
                            if flagged:db.execute('UPDATE transm SET adopted_corrected=?, adopted_translated=? WHERE '+' AND '.join(k+'=?' for k in KEY),flags+key)
                        wanted[key]=(*row,*flags)
                    for key in resets:
                        db.execute('UPDATE transm SET adopted_corrected=0, adopted_translated=0 WHERE '+' AND '.join(k+'=?' for k in KEY),key)
                        wanted[key]=(*wanted[key][:len(FIELDS)],0,0)
                    if stored_rows(db)[1]!=sorted(wanted.values(),key=lambda r:r[:len(KEY)]):
                        raise TranslationError(409,'transm 回读不一致')
                if identity(path)!=ident:raise TranslationError(409,'SQLite 文件已切换')
                db.commit()
            else:
                if identity(path)!=ident:raise TranslationError(409,'SQLite 文件已切换')
                db.rollback()
            return {**report,'state':'imported' if writing else 'preview','table_exists':exists or bool(writing and actions)}
        except BaseException:
            db.rollback();raise

def load_results(folder,reader):
    """Current result rows and historical rows are kept separate."""
    path=folder/DB_NAME;ident=identity(path)
    with closing(sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=10)) as db:
        authorize(db);db.execute('BEGIN')
        exists,stored=stored_rows(db)
        table=reader();index=source_index(table)
        task=strict_json(input_bytes(table));rows=[];stale=[]
        for values in stored:
            row=dict(zip(ALL_FIELDS,values));current=index.get((row['source_line'],row['sentence_index']))
            if current and row['fingerprint']==current[1] and row['target_language']==task['target_language']:
                for k in ('corrected','translated'):validate_text(row[k],current[0])
                rows.append(row)
            else:stale.append(row)
        if identity(path)!=ident:raise TranslationError(409,'SQLite 文件已切换')
        # The original rows belong to the same verified snapshot used above.
        source_rows=[{k:r[k] for k in ('source_line','sentence_index','raw','protected','translatable','type','level')} for r in table['rows']] if exists else []
        return {'schema':SCHEMA,'state':'ready' if exists else 'missing','task_id':task['task_id'],'rows':rows,'stale_rows':stale,'source_rows':source_rows,'source_document_hash':table['source_document_hash'],'mdLines':table['mdLines'],'mdlineSha256':table['mdlineSha256'],'adoption_revision':adoption_revision(task['task_id'],stored)}

def save_adoptions(folder,reader,revision,changes):
    """One CAS transaction. No client-provided text or schema operations."""
    if not isinstance(revision,str) or not re.fullmatch(r'[0-9a-f]{64}',revision) or not isinstance(changes,list) or not 1<=len(changes)<=1000:
        raise TranslationError(422,'采用保存参数错误')
    requested={}
    for c in changes:
        if not isinstance(c,dict) or set(c)!={'source_line','sentence_index','fingerprint','field','AI_ID'}:
            raise TranslationError(422,'采用字段错误')
        line,idx,fp,field,ai=(c[k] for k in ('source_line','sentence_index','fingerprint','field','AI_ID'))
        if type(line) is not int or line<1 or type(idx) is not int or idx<0 or not isinstance(fp,str) or not re.fullmatch(r'[0-9a-f]{64}',fp) or field not in FLAGS or ai is not None and (not isinstance(ai,str) or not AI_ID.fullmatch(ai)):
            raise TranslationError(422,'采用句身份错误')
        key=(line,idx,fp,field)
        if key in requested:raise TranslationError(422,'重复采用句')
        requested[key]=ai
    path=folder/DB_NAME;ident=identity(path)
    with closing(sqlite3.connect(path.as_uri()+'?mode=rw',uri=True,timeout=10)) as db:
        authorize(db,adoption=True);db.execute('BEGIN IMMEDIATE')
        try:
            exists,stored=stored_rows(db)
            if not exists:raise TranslationError(409,'校译结果表尚不存在')
            table=reader();index=source_index(table);task=strict_json(input_bytes(table))
            if adoption_revision(task['task_id'],stored)!=revision:raise TranslationError(409,'采用状态或答卷已变化，请重新核验')
            language=task['target_language']
            grouped={}
            for r in stored:
                if r[4]==language:grouped.setdefault(r[:3],[]).append(r)
            wanted={r[:len(KEY)]:r for r in stored}
            updates=[]
            for (line,idx,fp,field),ai in requested.items():
                current=index.get((line,idx));group=grouped.get((line,idx,fp),[])
                if not current or current[1]!=fp or not group or ai is not None and not any(r[3]==ai for r in group):
                    raise TranslationError(409,'采用句已过期或候选不存在')
                fi=FLAGS.index(field)
                if ai is not None:
                    selected=next(r for r in group if r[3]==ai)
                    validate_text(selected[len(KEY)+fi],current[0])
                    if fi==0:
                        raw=current[0]['raw'];value=refill(selected[len(KEY)],raw,current[0]['protected'])
                        def shape(t):
                            return (re.match(r'^\s*',t)[0],re.search(r'\s*$',t)[0],re.findall(r'(?:\r\n|\r|\n)[ \t]*',t))
                        if shape(raw)!=shape(value):raise TranslationError(409,'校正改变原句结构')
                for row in group:
                    k=row[:len(KEY)];r=list(wanted[k]);flag=int(row[3]==ai)
                    if r[len(FIELDS)+fi]!=flag:
                        r[len(FIELDS)+fi]=flag;wanted[k]=tuple(r);updates.append((field,flag,k))
            if updates:
                if not flags_exist(db):migrate_flags(db)
                for field,flag,key in updates:
                    db.execute('UPDATE transm SET '+field+'=? WHERE '+' AND '.join(k+'=?' for k in KEY),(flag,*key))
            expected=sorted(wanted.values(),key=lambda r:r[:len(KEY)])
            if stored_rows(db)[1]!=expected or identity(path)!=ident:raise TranslationError(409,'采用回读或文件身份不一致')
            db.commit()
            return {'schema':SCHEMA,'state':'adopted','task_id':task['task_id'],'adoption_revision':adoption_revision(task['task_id'],expected),'updated':len(updates)}
        except BaseException:
            db.rollback();raise
