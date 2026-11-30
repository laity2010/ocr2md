import {template,refill} from './refill.js';
import {correctionReview} from './correction-diff.js';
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
 // Final correction is a pure, snapshot-local projection. Retain source
 // whitespace boundaries and physical line breaks; never synthesize a
 // correction by combining fragments of different AI answers.
 function structure(value){
  return JSON.stringify([value.match(/^\s*/)[0],value.match(/\s*$/)[0],value.match(/(?:\r\n|\r|\n)[ \t]*/g)??[]]);
 }
 function resolveSentence(sourceLine,sentenceIndex,adoptedAI=null){
  const key=sourceLine+':'+sentenceIndex,r=sentences.get(key);
  if(!r)throw Error('原句身份无效');
  const result=(text,kind,aiID=null,reason=null)=>({source_line:sourceLine,sentence_index:sentenceIndex,text,kind,aiID,reason});
  if(!r.translatable)return result(r.raw,'original',null,'protected');
  const shape=structure(r.raw);
  const votes=aiIDs.map(id=>byAI.get(id).get(key));
  const eligible=value=>value!==undefined&&structure(value)===shape;
  if(votes.length>=2&&votes.every(value=>eligible(value)&&value===votes[0]))
   return result(votes[0],votes[0]===r.raw?'original':'consensus',null,votes[0]===r.raw?'unchanged':null);
  if(adoptedAI!==null){
   const value=byAI.get(adoptedAI)?.get(key);
   if(eligible(value))return result(value,'adopted',adoptedAI);
   return result(r.raw,'original',null,value===undefined?'adoption-unavailable':'structure-mismatch');
  }
  return result(r.raw,'original',null,votes.some(value=>value!==undefined&&!eligible(value))?'structure-mismatch':votes.length<2||votes.some(value=>value===undefined)?'incomplete':'disputed');
 }
 function resolveLine(line,adoptions,from){
  let end=from;
  const outputSentences=line.sentences.map(r=>{
   const resolved=resolveSentence(r.source_line,r.sentence_index,adoptions.get(r.source_line+':'+r.sentence_index)??null);
   const start=end;end+=resolved.text.length;
   return {...resolved,from:start,to:end};
  });
  return {id:line.id,sourceFrom:line.from,sourceTo:line.to,originalNumber:line.originalNumber,from,to:end,sentences:outputSentences};
 }
 function finalOutput(adoptions=new Map()){
  if(!(adoptions instanceof Map))throw TypeError('仲裁须为当前快照的句键 Map');
  let markdown='';const outputLines=[];
  for(const line of lines){
   const output=resolveLine(line,adoptions,markdown.length);
   markdown+=output.sentences.map(s=>s.text).join('');
   outputLines.push(output);
  }
  return {text:markdown,lines:outputLines};
 }

 function at(pos){
  // Binary search for the owning MDLine, not the physical CM line.
  let lo=0,hi=lines.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(lines[mid].to<=pos)lo=mid+1;else hi=mid;}
  return lines[lo]??(pos===text.length?lines.at(-1):undefined);
 }
 // Match the Sentence state's reviewProjection: immutable source, remapped
 // display offsets and original identity. Disagreement must be in the SAME
 // sentence, with two or more actual current answers, never a missing answer.
 const disputed=new Set();
 let originalNumber=1;
 for(const line of lines){
  line.originalNumber=originalNumber;
  originalNumber+=text.slice(line.from,line.to).split('\n').length-1;
  for(const r of line.sentences){
   if(!r.translatable)continue;
   const key=r.source_line+':'+r.sentence_index;
   const actual=aiIDs.map(ai=>byAI.get(ai).get(key)).filter(v=>v!==undefined);
   if(new Set(actual).size>1&&actual.some(v=>v!==r.raw)){disputed.add(line.id);break;}
  }
 }
 // Compute all AI votes together, only for the currently focused MDLine.
 // Reuse this projection across its panes; never accumulate a book-wide diff cache.
 let cachedLine=null,cachedDisplay=null;
 function candidateDisplay(ai,id){
  const line=byLine.get(id);if(!line)return {text:'',marks:[]};
  if(cachedLine!==line){
   const displays=new Map(aiIDs.map(id=>[id,{text:'',marks:[],originalMarks:[]}]));
   let rawOffset=0;
   for(const r of line.sentences){
    const key=r.source_line+':'+r.sentence_index;
    const answers=aiIDs.map(ai=>r.translatable?byAI.get(ai).get(key):undefined);
    const consensus=r.translatable?correctionReview(r.raw,answers):[];
    for(const [i,id] of aiIDs.entries()){
     const display=displays.get(id),answer=answers[i],offset=display.text.length;
     if(answer!==undefined){
      for(const mark of consensus[i].marks)display.marks.push(mark.kind==='added'?{...mark,from:mark.from+offset,to:mark.to+offset}:{...mark,pos:mark.pos+offset});
      for(const mark of consensus[i].originalMarks)display.originalMarks.push({...mark,from:mark.from+rawOffset,to:mark.to+rawOffset});
      display.text+=answer;
     }else display.text+=r.translatable?'〔缺失句 '+r.sentence_index+'〕':r.raw;
    }
    rawOffset+=r.raw.length;
   }
   const original=text.slice(line.from,line.to);
   for(const display of displays.values()){
    const header='校正句\n',divider='原句\n';
    const correctedFrom=header.length,correctedTo=correctedFrom+display.text.length;
    const beforeOriginal=header+display.text+(display.text.endsWith('\n')?'':'\n');
    const originalLabel=beforeOriginal.length,originalFrom=originalLabel+divider.length;
    const reviewText=beforeOriginal+divider+original;
    const marks=[{kind:'label',pos:0},...display.marks.filter(m=>m.kind==='added').map(m=>({...m,from:m.from+correctedFrom,to:m.to+correctedFrom})),
      {kind:'label',pos:originalLabel},...display.originalMarks.map(m=>({...m,from:m.from+originalFrom,to:m.to+originalFrom}))];
    // Section labels are display-only; gutter numbers restart in each section.
    const numbers=[null,...display.text.split('\n').slice(0,display.text.endsWith('\n')?-1:undefined).map((_,i)=>i+1),null,...original.split('\n').map((_,i)=>i+1)];
    display.review={text:reviewText,marks,numbers,correctedFrom,correctedTo,originalFrom};
   }
   cachedLine=line;cachedDisplay=displays;
  }
  return cachedDisplay.get(ai)??{text:'',marks:[]};
 }
 function candidate(ai,id){return candidateDisplay(ai,id).text;}
 function reviewDisplay(ai,id){return candidateDisplay(ai,id).review??{text:'',marks:[],numbers:[]};}
 function project(all=false,adoptions=null){
  let markdown='',physical=0;const visible=[],numbers=[],byLine=new Map();
  for(const line of lines){
   if(!all&&!disputed.has(line.id))continue;
   const from=markdown.length,output=adoptions===null?null:resolveLine(line,adoptions,from);
   const raw=output?output.sentences.map(s=>s.text).join(''):text.slice(line.from,line.to);
   // Gutter numbers reflect the original physical Markdown lines, not
   // the positions of filtered rows. No synthetic newline is appended.
   let number=line.originalNumber;
   if(!numbers.length||markdown.endsWith('\n'))numbers[physical]=number;
   for(let i=0;i<raw.length;i++)if(raw[i]==='\n')numbers[++physical]=++number;
   markdown+=raw;
   const row={...line,...(output??{}),sourceFrom:line.from,from,to:markdown.length};
   visible.push(row);byLine.set(row.id,row);
  }
  // The projected final LF creates an empty CM line. Do not show a gutter
  // number for a hidden following source line.
  if(!all&&markdown.endsWith('\n'))numbers.pop();
  function at(pos){
   if(!visible.length||pos<0||pos>markdown.length||pos===markdown.length&&markdown.endsWith('\n'))return null;
   let lo=0,hi=visible.length;
   while(lo<hi){const mid=(lo+hi)>>1;if(visible[mid].from<=pos)lo=mid+1;else hi=mid;}
   return visible[Math.max(0,lo-1)]??null;
  }
  return {text:markdown,lines:visible,byLine,numbers,at};
 }
 return Object.freeze({text,lines,byLine,aiIDs,at,candidate,candidateDisplay,reviewDisplay,disputed,project,projectFinal:(all=false,adoptions=new Map())=>project(all,adoptions),resolveSentence,finalOutput});
}
