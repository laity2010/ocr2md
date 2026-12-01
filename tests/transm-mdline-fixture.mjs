// Test-only authority fixture. Production code never derives structure.
import {createHash} from 'node:crypto';
const sha=s=>createHash('sha256').update(s).digest('hex');
const canonical=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
export function authorityReply(value){
 const source_rows=value.source_rows.map(r=>({...r,type:r.type??'text',level:r.level??''}));
 const markdown=source_rows.map(r=>r.raw).join('');
 const source_document_hash=sha(markdown);
 const parts=markdown.split('\n'),lines=parts.slice(0,-1).map(t=>t+'\n');if(parts.at(-1))lines.push(parts.at(-1));
 let cursor=0;
 const mdLines=lines.map((raw,i)=>{
  const r=source_rows.find(s=>s.source_line===i+1),text=raw.endsWith('\n')?raw.slice(0,-1):raw;
  const m={source_line:i+1,logical_id:i+1,base_blockid:i+1,line_offset:0,p:0,b:i+1,s:0,pbs:'p0b'+(i+1)+'s0',type:r?.type??'text',level:r?.level??'',line_type:text?'text':'blank',title_level:null,from:cursor,to:cursor+raw.length,textTo:cursor+text.length};
  cursor=m.to;return m;
 });
 return {...value,source_rows,source_document_hash,mdLines,mdlineSha256:sha(canonical({sha256:source_document_hash,mdLines}))};
}
