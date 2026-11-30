"""Independent AI results; only explicit import writes the owned table."""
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
INSERT='INSERT INTO transm ('+','.join(FIELDS)+') VALUES ('+','.join('?' for _ in FIELDS)+')'
UPDATE=('UPDATE transm SET '+','.join(k+'=?' for k in FIELDS[len(KEY):])+
        ' WHERE '+' AND '.join(k+'=?' for k in KEY))
MAX_TOTAL=64*1024*1024
MAX_FILES=100

def source_index(table):
    """Fingerprint excludes whole-document identity but includes entire MDLine,
    RAW, boundaries and actual protected values, not only masked text."""
    if table.get('state')!='ready':raise TranslationError(409,'请先初始化并核验当前译句表')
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

def authorize(db,write=False):
    def check(action,a,b,dbname,source):
        if source is not None:return sqlite3.SQLITE_DENY
        if action in (sqlite3.SQLITE_SELECT,sqlite3.SQLITE_TRANSACTION):return sqlite3.SQLITE_OK
        if action==sqlite3.SQLITE_READ and dbname=='main' and a in ('transm','sqlite_master','sqlite_schema'):return sqlite3.SQLITE_OK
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
    if owned!=[('table','transm','transm',DDL)]:
        raise TranslationError(409,'transm 表结构不兼容，保留原表')
    return True,db.execute('SELECT '+','.join(FIELDS)+' FROM transm ORDER BY '+','.join(KEY)).fetchall()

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
        elif mode=='full' and row!=prior:action='updated'
        elif not prior[len(KEY)].strip() or not prior[len(KEY)+1].strip():action='updated'
        else:action='skipped'
        counts[action]+=1;by_file[row[3]][action]+=1
        if action!='skipped':actions.append((action,row))
    token=sha(canonical({'mode':mode,'task_id':task['task_id'],'input_sha256':input_sha,'files':files,'stored':stored,'exists':exists}))
    report={'schema':SCHEMA,'mode':mode,'task_id':task['task_id'],'plan_sha256':token,'table_exists':exists,
            'files':files,'inserted':counts['inserted'],'updated':counts['updated'],'skipped':counts['skipped'],
            'changed_fingerprint':counts['changed_fingerprint'],'rejected_files':sum(f['state']=='rejected' for f in files)}
    return report,actions

def import_results(folder,reader,common,mode,expected_plan=None):
    """Preview is read-only. Apply repeats the plan under a reserved lock."""
    path=folder/DB_NAME;ident=identity(path);writing=expected_plan is not None
    with closing(sqlite3.connect(path.as_uri()+('?mode=rw' if writing else '?mode=ro'),uri=True,timeout=10)) as db:
        authorize(db,writing);db.execute('BEGIN IMMEDIATE' if writing else 'BEGIN')
        try:
            exists,stored=stored_rows(db)
            table=reader()
            report,actions=plan(folder,table,common,mode,exists,stored)
            if writing:
                if report['plan_sha256']!=expected_plan:raise TranslationError(409,'导入预检已变化，请重新扫描；未写入')
                if actions:
                    if not exists:db.execute(DDL)
                    for action,row in actions:
                        if action=='inserted':db.execute(INSERT,row)
                        else:db.execute(UPDATE,row[len(KEY):]+row[:len(KEY)])
                    wanted={r[:len(KEY)]:r for r in stored};wanted.update({r[:len(KEY)]:r for _,r in actions})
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
            row=dict(zip(FIELDS,values));current=index.get((row['source_line'],row['sentence_index']))
            if current and row['fingerprint']==current[1] and row['target_language']==task['target_language']:
                for k in ('corrected','translated'):validate_text(row[k],current[0])
                rows.append(row)
            else:stale.append(row)
        if identity(path)!=ident:raise TranslationError(409,'SQLite 文件已切换')
        # Same verified preparation snapshot as the fingerprint check above.
        source_rows=[{k:r[k] for k in ('source_line','sentence_index','raw','protected','translatable')} for r in table['rows']] if exists else []
        return {'schema':SCHEMA,'state':'ready' if exists else 'missing','task_id':task['task_id'],'rows':rows,'stale_rows':stale,'source_rows':source_rows}
