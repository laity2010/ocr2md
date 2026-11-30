import {refill,template} from './refill.js';
// Pure, read-only projection. MDLine identity is not a physical CM line number.
export function createComparison(sourceRows,rows){
  const lines=[],byLine=new Map(),byKey=new Map(),byAI=new Map();
  const aiIDs=[...new Set(rows.filter(r=>!r.stale).map(r=>r.AI_ID))].sort();
  let text='',previous=null;
  for(const r of sourceRows){
    if(!Number.isSafeInteger(r?.source_line)||r.source_line<1||!Number.isSafeInteger(r.sentence_index)||r.sentence_index<0||typeof r.raw!=='string'||typeof r.translatable!=='boolean'||!Array.isArray(r.protected))throw Error('原句结构无效');
    const same=previous?.source_line===r.source_line;
    if(same?r.sentence_index!==previous.sentence_index+1:r.sentence_index!==0||previous&&r.source_line<=previous.source_line)throw Error('原句序列无效');
    template(r.raw,r.protected);
    let line=byLine.get(r.source_line);
    if(!line){line={sourceLine:r.source_line,from:text.length,to:text.length,rows:[]};byLine.set(r.source_line,line);lines.push(line);}
    line.rows.push(r);text+=r.raw;line.to=text.length;
    byKey.set(r.source_line+':'+r.sentence_index,r);previous=r;
  }
  for(const r of rows){
    if(r.stale)continue;
    const key=r.source_line+':'+r.sentence_index,source=byKey.get(key);
    if(!source?.translatable)throw Error('当前校译记录缺少原句');
    let ai=byAI.get(r.AI_ID);if(!ai){ai=new Map();byAI.set(r.AI_ID,ai);}
    if(ai.has(key))throw Error('当前 AI 句身份重复');
    ai.set(key,refill(r.corrected,source.raw,source.protected));
  }
  function candidate(ai,sourceLine){
    const line=byLine.get(sourceLine);if(!line)return '';
    const answers=byAI.get(ai);
    return line.rows.map(r=>!r.translatable?r.raw:answers?.get(r.source_line+':'+r.sentence_index)??'〔缺失句 '+r.sentence_index+'〕').join('');
  }
  function at(pos){return lines.find(l=>pos>=l.from&&pos<l.to)??(pos===text.length?lines.at(-1):null);}
  return Object.freeze({text,lines,byLine,aiIDs,candidate,at});
}
