// Coordinates belong to the exact projected Markdown, not to original gutters.
// Markdown-it token maps are physical, 1-based, half-open line ranges.
export function previewLocations(projection){
 const text=projection?.text??'',starts=[0];
 for(let i=0;i<text.length;i++)if(text[i]==='\n')starts.push(i+1);
 function physical(pos){
  let lo=0,hi=starts.length;
  while(lo<hi){const m=(lo+hi)>>1;if(starts[m]<=pos)lo=m+1;else hi=m;}
  return lo;
 }
 function range(line){
  if(!line||line.to<=line.from)return null;
  return {start:physical(line.from),end:physical(line.to-1)+1};
 }
 function locate(start,end){
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||start>starts.length||end<=start||end>starts.length+1)return null;
  const from=starts[start-1],to=starts[end-1]??text.length;
  const line=projection?.at(from);
  if(line&&line.from<to&&line.to>from)return line;
  return null;
 }
 return Object.freeze({range,locate});
}
