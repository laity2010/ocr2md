// Map markdown-it's 1-based physical token ranges to the exact visible
// projection. Original source gutter numbers are deliberately not used.
export function previewLocations(projection){
 const text=projection?.text??'',starts=[0];
 for(let i=0;i<text.length;i++)if(text[i]==='\n')starts.push(i+1);
 function numberAt(pos){
  let lo=0,hi=starts.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(starts[mid]<=pos)lo=mid+1;else hi=mid;}
  return lo;
 }
 function range(line){
  return line&&line.to>line.from?{start:numberAt(line.from),end:numberAt(line.to-1)+1}:null;
 }
 function locate(start,end){
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||start>starts.length||end<=start||end>starts.length+1)return null;
  const from=starts[start-1],to=starts[end-1]??text.length;
  const line=projection?.at(from);
  return line&&line.from<to&&line.to>from?line:null;
 }
 return Object.freeze({range,locate});
}
