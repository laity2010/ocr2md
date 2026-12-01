import {createComparison} from './comparison.js';
/** WP06A server owns the scan and transaction. Only send its fixed parameters. */
export async function requestTransm(operation,{path,taskId},mode,signal,plan,{fetcher=fetch}={}){
  const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
  if(!['preview','import'].includes(operation)||!['incremental','full'].includes(mode)||!digest(taskId)||!path?.startsWith('/')||operation==='import'&&!digest(plan))throw Error('校译导入参数无效');
  const body={workspace:path,mode};if(operation==='import')body.plan_sha256=plan;
  const response=await fetcher('/labs/lab-transm/api/transm/'+operation,{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  const value=await response.json().catch(()=>null);
  if(!response.ok)throw Error(value?.error||'HTTP '+response.status);
  if(signal?.aborted)throw Error('请求已取消');
  const counts=['inserted','updated','skipped','changed_fingerprint','rejected_files','reset_adoptions'];
  if(value?.schema!=='ocr2md-transm/v1'||value.state!==(operation==='import'?'imported':'preview')||value.task_id!==taskId||value.mode!==mode||!digest(value.plan_sha256)||operation==='import'&&value.plan_sha256!==plan||!Array.isArray(value.files)||!counts.every(k=>Number.isSafeInteger(value[k])&&value[k]>=0)||typeof value.table_exists!=='boolean'||mode==='incremental'&&value.reset_adoptions!==0)throw Error('校译导入回执不匹配当前任务');
  return value;
}

/** Read the existing result table; do not initialize or rescan answer files. */
export async function loadTransm(path,taskId,{fetcher=fetch,signal}={}){
  const response=await fetcher('/labs/lab-transm/api/transm/load?'+new URLSearchParams({workspace:path}),{method:'GET',cache:'no-store',credentials:'same-origin',signal});
  const value=await response.json().catch(()=>null);
  if(!response.ok)throw Error(value?.error||'HTTP '+response.status);
  if(signal?.aborted)throw Error('翻译表加载已取消');
  if(value?.schema!=='ocr2md-transm/v1'||!['ready','missing'].includes(value.state)||!(/^[0-9a-f]{64}$/.test(value.task_id)&&typeof value.task_id==='string')||(taskId!=null&&value.task_id!==taskId)||!Array.isArray(value.rows)||!Array.isArray(value.stale_rows)||value.state==='missing'&&(value.rows.length||value.stale_rows.length))throw Error('翻译表来源或状态无效');
  const fields=['fingerprint','AI_ID','target_language','corrected','translated','task_id','result_sha256'];
  // Only current rows have been matched by the server against the verified
  // source fingerprint. Never borrow metadata for a historical fingerprint.
  if(!Array.isArray(value.source_rows)||value.state==='missing'&&value.source_rows.length)throw Error('原句快照无效');
  const canonical=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
  const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
  const mdLines=value.mdLines;
  if(!Array.isArray(mdLines)||!/^[0-9a-f]{64}$/.test(value.source_document_hash)||await sha(canonical({sha256:value.source_document_hash,mdLines}))!==value.mdlineSha256)throw Error('MDLine 属性摘要缺失或不符');
  if(value.state==='ready'&&await sha(value.source_rows.map(s=>s.raw).join(''))!==value.source_document_hash)throw Error('MDLine 原文摘要不符');
  const metadata=new Map();
  for(const s of value.source_rows){
    const m=mdLines[s.source_line-1],key=s.source_line+':'+s.sentence_index;
    if(!m||m.source_line!==s.source_line||typeof m.type!=='string'||!m.type.trim()||typeof m.level!=='string'||!/^>*$/.test(m.level)||s.type!==m.type||s.level!==m.level||metadata.has(key))throw Error('MDLine 属性或身份无效');
    metadata.set(key,Object.freeze({...m}));
  }
  const seen=new Set();
  function row(r,stale){
    if(!Number.isSafeInteger(r?.source_line)||r.source_line<1||!Number.isSafeInteger(r.sentence_index)||r.sentence_index<0||!fields.every(k=>typeof r[k]==='string')||!['fingerprint','task_id','result_sha256'].every(k=>/^[0-9a-f]{64}$/.test(r[k])))throw Error('翻译表行无效');
    const key=JSON.stringify([r.source_line,r.sentence_index,r.fingerprint,r.AI_ID,r.target_language]);
    if(seen.has(key))throw Error('翻译表行身份重复');seen.add(key);
    for(const field of ['adopted_corrected','adopted_translated'])if(r[field]!==undefined&&r[field]!==0&&r[field]!==1)throw Error('采用标记无效');
    const attrs=stale?null:metadata.get(r.source_line+':'+r.sentence_index);
    if(!stale&&!attrs)throw Error('当前校译记录缺少 MDLine 属性');
    return Object.freeze({...r,adopted_corrected:r.adopted_corrected??0,adopted_translated:r.adopted_translated??0,stale,...(attrs?{type:attrs.type,level:attrs.level,pbs:attrs.pbs,line_type:attrs.line_type,title_level:attrs.title_level,mdline:attrs}:{})});
  }
  const rows=Object.freeze(value.rows.map(r=>row(r,false)));
  const staleRows=Object.freeze(value.stale_rows.map(r=>row(r,true)));
  const comparison=createComparison(value.source_rows,rows);
  if(value.adoption_revision!==undefined&&!/^[0-9a-f]{64}$/.test(value.adoption_revision))throw Error('采用摘要无效');
  return Object.freeze({state:value.state,taskId:value.task_id,adoptionRevision:value.adoption_revision??null,rows,staleRows,mdLines:Object.freeze(mdLines.map(m=>Object.freeze({...m}))),mdlineSha256:value.mdlineSha256,comparison});
}

/** Explicit save; never called from read-only load. CAS prevents stale writes. */
export async function saveTransmAdoptions(path,taskId,revision,changes,{fetcher=fetch,signal}={}){
 const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
 if(!path?.startsWith('/')||!digest(taskId)||!digest(revision)||!Array.isArray(changes)||!changes.length||changes.length>1000)throw Error('采用保存参数无效');
 const response=await fetcher('/labs/lab-transm/api/transm/adopt',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspace:path,adoption_revision:revision,changes}),signal});
 const value=await response.json().catch(()=>null);
 if(!response.ok)throw Error(value?.error||'HTTP '+response.status);
 if(signal?.aborted||value?.schema!=='ocr2md-transm/v1'||value.state!=='adopted'||value.task_id!==taskId||!digest(value.adoption_revision)||!Number.isSafeInteger(value.updated)||value.updated<0)throw Error('采用保存回执无效');
 return value;
}
