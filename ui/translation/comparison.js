import {template,refill} from './refill.js';
// Ephemeral projection only: original text and current answers are immutable.
export function createComparison(sourceRows,answers){
 const lines=[],byLine=new Map(),sentences=new Map(),byAI=new Map();
 let text='',last=null;
 for(const row of sourceRows){
  if(!Number.isSafeInteger(row?.source_line)||row.source_line<1||!Number.isSafeInteger(row.sentence_index)||row.sentence_index<0||typeof row.raw!=='string'||typeof row.translatable!=='boolean'||!Array.isArray(row.protected))throw Error('原句结构无效');
  const same=last?.source_line===row.source_line;
  if(same?row.sentence_index!==last.sentence_index+1:row.sentence_index!==0||last&&row.source_line<=last.source_line)throw Error('原句序列无效');
  template(row.raw,row.protected);
  let line=byLine.get(row.source_line);
  if(!line){line={id:row.source_line,from:text.length,to:text.length,sentences:[]};lines.push(line);byLine.set(line.id,line);}
  line.sentences.push(row);text+=row.raw;line.to=text.length;
  sentences.set(row.source_line+':'+row.sentence_index,row);last=row;
 }
 for(const answer of answers){
  if(answer.stale)continue;
  const key=answer.source_line+':'+answer.sentence_index,source=sentences.get(key);
  if(!source?.translatable)throw Error('当前校译记录缺少原句');
  let ai=byAI.get(answer.AI_ID);
  if(!ai){ai=new Map();byAI.set(answer.AI_ID,ai);}
  if(ai.has(key))throw Error('当前 AI 句身份重复');
  ai.set(key,refill(answer.corrected,source.raw,source.protected));
 }
 const aiIDs=[...byAI.keys()].sort();
 function at(pos){
  // Binary search for the owning MDLine, not the physical CM line.
  let lo=0,hi=lines.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(lines[mid].to<=pos)lo=mid+1;else hi=mid;}
  return lines[lo]??(pos===text.length?lines.at(-1):undefined);
 }
 function candidate(ai,id){
  const line=byLine.get(id);if(!line)return '';
  const map=byAI.get(ai);
  return line.sentences.map(r=>r.translatable?(map?.get(r.source_line+':'+r.sentence_index)??'〔缺失句 '+r.sentence_index+'〕'):r.raw).join('');
 }
 return Object.freeze({text,lines,byLine,aiIDs,at,candidate});
}
