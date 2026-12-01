/** Public read-only Sentence snapshot consumer. No SQL writer or local persistence. */
const fields=['source_document_hash','source_line','source_line_hash','sentence_index','from_utf16','to_utf16','raw','type','level','candidates_json','review_state','adopted_engine'].sort();
const digestPattern=/^[0-9a-f]{64}$/;
const check=(condition,message)=>{if(!condition)throw Error(message);};
const validDigest=value=>typeof value==='string'&&digestPattern.test(value);
export async function sha256(text){
  const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return [...new Uint8Array(data)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export function canonicalRows(rows){
  return JSON.stringify(rows.map(r=>Object.fromEntries(fields.map(k=>[k,r[k]]))));
}
export const canonicalAttributes=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(canonicalAttributes).join(',')+']':'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalAttributes(value[k])).join(',')+'}';
export async function validateMdlineAttributes(snapshot){
  const attrs=snapshot.mdLines,markdown=snapshot.rows.map(r=>r.raw).join('');
  check(Array.isArray(attrs)&&validDigest(snapshot.mdlineSha256)&&await sha256(canonicalAttributes({sha256:snapshot.source_document_hash,mdLines:attrs}))===snapshot.mdlineSha256,'MDLine 属性清单缺失或摘要不符');
  const parts=markdown.split('\n'),lines=parts.slice(0,-1).map(t=>t+'\n');if(parts.at(-1))lines.push(parts.at(-1));
  check(lines.length===attrs.length,'MDLine 属性覆盖不完整');
  let offset=0;
  for(const [i,m] of attrs.entries()){
    const raw=lines[i],text=raw.endsWith('\n')?raw.slice(0,-1):raw;
    check(m&&['logical_id','base_blockid','line_offset','p','b','s'].every(k=>Number.isSafeInteger(m[k])&&m[k]>=0)&&m.logical_id>0&&m.base_blockid>0&&
      m.source_line===i+1&&m.from===offset&&m.to===offset+raw.length&&m.textTo===offset+text.length&&m.pbs==='p'+m.p+'b'+m.b+'s'+m.s&&
      typeof m.type==='string'&&m.type.trim()&&typeof m.level==='string'&&/^>*$/.test(m.level)&&['title','text','blank'].includes(m.line_type)&&
      (m.line_type==='title'?Number.isInteger(m.title_level)&&m.title_level>=1&&m.title_level<=6:m.title_level===null),'MDLine 属性或坐标无效');
    offset+=raw.length;
  }
  const hashes=new Map();
  for(const r of snapshot.rows){
    const m=attrs[r.source_line-1];check(m&&r.type===m.type&&r.level===m.level,'原句与所属 MDLine 属性不一致');
    if(!hashes.has(r.source_line))hashes.set(r.source_line,await sha256(lines[r.source_line-1]));
    check(r.source_line_hash===hashes.get(r.source_line),'MDLine 行身份不一致');
  }
  return Object.freeze(attrs.map(m=>Object.freeze({...m})));
}
export async function validateOriginalSnapshot(snapshot){
  check(snapshot?.schema==='ocr2md-sentence-snapshot/v1'&&validDigest(snapshot.source_document_hash)&&validDigest(snapshot.sentence_sha256)&&Array.isArray(snapshot.rows),'原句快照契约无效');
  let last=null;
  for(const row of snapshot.rows){
    check(row&&typeof row==='object'&&Object.keys(row).sort().join(',')===fields.join(','),'原句记录字段无效');
    check(row.source_document_hash===snapshot.source_document_hash&&validDigest(row.source_line_hash)&&Number.isSafeInteger(row.source_line)&&row.source_line>0&&Number.isSafeInteger(row.sentence_index)&&row.sentence_index>=0&&Number.isSafeInteger(row.from_utf16)&&Number.isSafeInteger(row.to_utf16)&&row.from_utf16>=0&&row.to_utf16>=row.from_utf16&&typeof row.raw==='string'&&typeof row.type==='string'&&row.type.length>0&&typeof row.level==='string'&&/^>*$/.test(row.level),'原句记录身份或属性无效');
    const same=last&&last.source_line===row.source_line;
    check(same?(row.sentence_index===last.sentence_index+1&&row.from_utf16===last.to_utf16&&row.type===last.type&&row.level===last.level&&row.source_line_hash===last.source_line_hash&&!last.raw.includes('\n')):((!last||row.source_line>last.source_line)&&row.sentence_index===0&&row.from_utf16===0),'原句顺序或范围无效');
    const length=row.to_utf16-row.from_utf16;
    check(row.raw.length>=length&&!row.raw.slice(0,length).includes('\n')&&(!row.raw.slice(length)||row.raw.slice(length).startsWith('\n')),'原句 RAW 范围无效');
    check(row.sentence_index===0?(typeof row.candidates_json==='string'&&typeof row.review_state==='string'&&(row.adopted_engine===null||typeof row.adopted_engine==='string')):([row.candidates_json,row.review_state,row.adopted_engine].every(v=>v===null)),'原句仲裁元数据无效');
    last=row;
  }
  check(await sha256(canonicalRows(snapshot.rows))===snapshot.sentence_sha256,'原句记录摘要不一致');
  check(await sha256(snapshot.rows.map(row=>row.raw).join(''))===snapshot.source_document_hash,'原句原文摘要不一致');
  const mdLines=await validateMdlineAttributes(snapshot);
  return Object.freeze({schema:snapshot.schema,source_document_hash:snapshot.source_document_hash,sentence_sha256:snapshot.sentence_sha256,mdlineSha256:snapshot.mdlineSha256,mdLines,rows:Object.freeze(snapshot.rows.map(r=>Object.freeze({...r})))});
}
export async function readOriginalSnapshot(workspace,{fetcher=fetch,signal}={}){
  check(typeof workspace==='string'&&workspace.startsWith('/'),'请先绑定资料目录');
  const response=await fetcher('/labs/lab-sentence/api/sentence/snapshot?'+new URLSearchParams({workspace}),{method:'GET',cache:'no-store',credentials:'same-origin',signal});
  const result=await response.json().catch(()=>null);
  if(!response.ok)throw Error(typeof result?.error==='string'?result.error:'HTTP '+response.status);
  return validateOriginalSnapshot(result);
}
