// Character-level diff in Unicode code points, output offsets in CM6 UTF-16.
// Common prefix/suffix stay unmarked. Bound the LCS memory for extreme OCR lines.
function editEvents(raw,corrected){
 if(raw===corrected)return [];
 const a=Array.from(raw),b=Array.from(corrected);let start=0,end=0;
 while(start<a.length&&start<b.length&&a[start]===b[start])start++;
 while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end])end++;
 const x=a.slice(start,a.length-end),y=b.slice(start,b.length-end);
 let pos=b.slice(0,start).join('').length,source=a.slice(0,start).join('').length,slot=0;
 const events=[];
 function add(text,coarse=false){
  const from=pos;pos+=text.length;
  events.push({kind:'added',from,to:pos,source,slot:slot++,text,coarse});
 }
 function remove(text,coarse=false){
  events.push({kind:'removed',pos,source,text,coarse});
  source+=text.length;slot=0;
 }
 const n=x.length,m=y.length;
 if((n+1)*(m+1)>1000000){if(n)remove(x.join(''),true);if(m)add(y.join(''),true);return events;}
 const stride=m+1,dp=new Uint32Array((n+1)*stride);
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)dp[i*stride+j]=x[i]===y[j]?1+dp[(i+1)*stride+j+1]:Math.max(dp[(i+1)*stride+j],dp[i*stride+j+1]);
 let i=0,j=0;
 while(i<n||j<m){
  if(i<n&&j<m&&x[i]===y[j]){pos+=y[j].length;source+=x[i].length;slot=0;i++;j++;}
  else if(i<n&&(j===m||dp[(i+1)*stride+j]>=dp[i*stride+j+1]))remove(x[i++]);
  else add(y[j++]);
 }
 return events;
}

// Coalesce adjacent edits only when their consensus state also matches.
// Keep the original two-field/three-field display contract for ordinary diffs.
function displayMarks(events,classify=null){
 const marks=[];
 for(const e of events){
  const agreed=classify?.(e),last=marks.at(-1);
  const same=last?.kind===e.kind&&last.agreed===agreed;
  if(e.kind==='added'){
   if(same&&last.to===e.from)last.to=e.to;
   else marks.push({kind:'added',from:e.from,to:e.to,...(classify?{agreed}:{})});
  }else{
   if(same&&last.pos===e.pos)last.text+=e.text;
   else marks.push({kind:'removed',pos:e.pos,text:e.text,...(classify?{agreed}:{})});
  }
 }
 return marks;
}

export function correctionDiff(raw,corrected){
 return displayMarks(editEvents(raw,corrected));
}

// Reuse the Unicode-aware bounded edit engine for CodeMirror changes.
// Offsets refer to the BEFORE document; unchanged islands are never replaced.
export function correctionChanges(raw,corrected,offset=0){
 const changes=[];
 for(const event of editEvents(raw,corrected)){
  const from=offset+event.source;
  let change=changes.at(-1);
  if(!change||change.to!==from){change={from,to:from,insert:''};changes.push(change);}
  if(event.kind==='removed')change.to+=event.text.length;
  else change.insert+=event.text;
 }
 return changes;
}

// Same original sentence, same source UTF-16 offset, same character.
// Insertions additionally match their ordinal at that source boundary.
// A missing current answer cannot vote; a lone answer is not consensus.
// The existing bounded LCS fallback must not assert partial character agreement.
const eventKey=e=>JSON.stringify([e.kind,e.source,e.kind==='added'?e.slot:null,e.text]);
export function correctionReview(raw,answers){
 const events=answers.map(answer=>answer===undefined?null:editEvents(raw,answer));
 const complete=events.length>=2&&events.every(e=>e!==null);
 const identical=complete&&answers.every(a=>a===answers[0]);
 const votes=new Map();
 if(complete&&!identical){
  for(const list of events)for(const key of new Set(list.filter(e=>!e.coarse).map(eventKey)))votes.set(key,(votes.get(key)??0)+1);
 }
 const agreed=e=>identical||complete&&!e.coarse&&votes.get(eventKey(e))===events.length;
 return events.map(list=>{
  if(list===null)return null;
  const originalMarks=[];
  for(const e of list){
   if(e.kind!=='removed')continue;
   const mark={kind:'removed-original',from:e.source,to:e.source+e.text.length,agreed:agreed(e)};
   const previous=originalMarks.at(-1);
   if(previous?.to===mark.from&&previous.agreed===mark.agreed)previous.to=mark.to;
   else originalMarks.push(mark);
  }
  return {marks:displayMarks(list,agreed),originalMarks};
 });
}
export function correctionConsensus(raw,answers){
 return correctionReview(raw,answers).map(review=>review?.marks??null);
}
