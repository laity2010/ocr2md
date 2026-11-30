"""Calibration owner: public preparation snapshot, original transm transaction."""
from contextlib import closing
import http.client
import hashlib
import json
import os
import sqlite3
import stat
import re
from urllib.parse import urlencode,parse_qs

DB_NAME='ocr2md.v2.sqlite'
DIGEST=re.compile(r'[0-9a-f]{64}\Z')
MAX_SNAPSHOT=32*1024*1024

class TranslationError(Exception):
    def __init__(self,code,message):
        super().__init__(message);self.code=code

def public_get(path,cookie):
    port=int(os.environ.get('OCR2MD_LABS_GATEWAY_PORT','4414'))
    with closing(http.client.HTTPConnection('127.0.0.1',port,timeout=30)) as conn:
        conn.request('GET',path,headers={'Cookie':cookie,'Cache-Control':'no-store'})
        response=conn.getresponse()
        raw=response.read(MAX_SNAPSHOT+1)
        if len(raw)>MAX_SNAPSHOT:raise TranslationError(413,'上游快照超限')
        try:value=json.loads(raw)
        except (ValueError,UnicodeError):value=None
        return response.status,value

def public_preparation(folder,cookie):
    status,value=public_get('/labs/lab-translation/api/translation/load?'+urlencode({'workspace':str(folder)}),cookie)
    if status!=200:
        raise TranslationError(status if status in (403,404,409) else 503,'待译句表读取失败，请回待译州检查')
    if not isinstance(value,dict) or value.get('schema')!='ocr2md-translation-preparation/v2' or value.get('state')!='ready':
        raise TranslationError(409,'请先初始化并核验当前译句表')
    if not isinstance(value.get('rows'),list) or not all(isinstance(value.get(k),str) and DIGEST.fullmatch(value[k]) for k in ('source_document_hash','sentence_sha256')):
        raise TranslationError(409,'待译句表公开快照无效')
    return value

def assert_owner(cookie):
    # Fail closed while the old write endpoint still exists (including rollback).
    # This public retirement receipt contains no workspace data. No dual writer.
    status,value=public_get('/labs/lab-translation/api/transm/ownership',cookie)
    if status!=410 or value!={'owner':'lab-transm','state':'retired'}:
        raise TranslationError(409,'旧校译写入端口尚未退役，暂不允许导入')

def identity(path):
    try:st=path.lstat()
    except FileNotFoundError:raise TranslationError(409,'缺少上游 SQLite') from None
    if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1:raise TranslationError(403,'SQLite 必须是独立普通文件')
    return st.st_dev,st.st_ino

def input_bytes(table):
    if table.get('state')!='ready':raise TranslationError(409,'译句表尚不可用')
    lines=[]
    for r in table['rows']:
        if not r['translatable']:continue
        if not lines or lines[-1]['source_line']!=r['source_line']:
            lines.append({'source_line':r['source_line'],'type':r['type'],'level':r['level'],'sentences':[]})
        lines[-1]['sentences'].append({'sentence_index':r['sentence_index'],'text':r['text']})
    data={'schema':'ocr2md-trans/v1','source_sha256':table['source_document_hash'],'sentence_sha256':table['sentence_sha256'],'target_language':'zh-CN','mdlines':lines}
    task_id=hashlib.sha256(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode('utf-8')).hexdigest()
    return (json.dumps({'schema':data['schema'],'task_id':task_id,**{k:v for k,v in data.items() if k!='schema'}},ensure_ascii=False,indent=2)+'\n').encode('utf-8')

def handle(handler,operation,parsed,common):
    def respond(code,obj):handler.respond(code,json.dumps(obj,ensure_ascii=False),'application/json; charset=utf-8')
    try:
        if common is None:raise TranslationError(503,'Frame 授权服务不可用')
        if operation in ('transm/load','transm/preview','transm/import','transm/adopt'):
            from .transm import load_results,import_results,save_adoptions
            cookie=handler.headers.get('Cookie','')
            if operation=='transm/load':
                if handler.command!='GET':raise TranslationError(405,'翻译表加载仅允许 GET')
                args=parse_qs(parsed.query,keep_blank_values=True)
                if set(args)!={'workspace'} or len(args['workspace'])!=1:raise TranslationError(422,'翻译表加载参数错误')
                folder=common.checked_workspace(args['workspace'][0],common.authorized_roots(cookie))
                respond(200,load_results(folder,lambda:public_preparation(folder,cookie)))
                return
            if handler.command!='POST':raise TranslationError(405,'校译导入预检及执行仅允许 POST')
            if handler.headers.get('Origin') not in common.ALLOWED_ORIGINS:raise TranslationError(403,'拒绝未授权来源')
            if handler.headers.get('Transfer-Encoding'):raise TranslationError(400,'不支持 chunked')
            try:size=int(handler.headers.get('Content-Length','-1'))
            except ValueError:size=-1
            if not 2<=size<=(262144 if operation=='transm/adopt' else 8192):raise TranslationError(413,'请求体超限')
            raw=handler.rfile.read(size)
            if len(raw)!=size:raise TranslationError(400,'请求体不完整')
            p=json.loads(raw)
            if operation=='transm/adopt':
                if not isinstance(p,dict) or set(p)!={'workspace','adoption_revision','changes'}:
                    raise TranslationError(422,'采用保存请求字段错误')
                folder=common.checked_workspace(p['workspace'],common.authorized_roots(cookie))
                assert_owner(cookie)
                respond(200,save_adoptions(folder,lambda:public_preparation(folder,cookie),p['adoption_revision'],p['changes']))
                return
            fields={'workspace','mode'}|({'plan_sha256'} if operation=='transm/import' else set())
            if not isinstance(p,dict) or set(p)!=fields or p['mode'] not in ('full','incremental'):
                raise TranslationError(422,'校译导入请求字段错误')
            if operation=='transm/import' and (not isinstance(p['plan_sha256'],str) or not DIGEST.fullmatch(p['plan_sha256'])):
                raise TranslationError(422,'导入预检摘要错误')
            folder=common.checked_workspace(p['workspace'],common.authorized_roots(cookie))
            if operation=='transm/import':assert_owner(cookie)
            respond(200,import_results(folder,lambda:public_preparation(folder,cookie),common,p['mode'],p.get('plan_sha256')))
            return
        raise TranslationError(404,'未知校译接口')
    except TranslationError as e:respond(e.code,{'error':str(e)})
    except (ValueError,TypeError,KeyError,UnicodeError):respond(409,{'error':'原句或保护结构校验失败，未确认写入'})
    except (sqlite3.DatabaseError,http.client.HTTPException,OSError):respond(503,{'error':'校译结果操作未确认成功，请重试'})
    except Exception as e:
        if type(e).__name__ in ('AccessError','WorkspaceIOError') and hasattr(e,'code'):respond(e.code,{'error':str(e)})
        else:raise
