import assert from 'node:assert/strict';
import {prepareV2PdfLoad,V2_PDF_CHUNK} from '../ui/v2-pdf-range-transport.js';
const length=16*1024*1024,version='a'.repeat(64);
class Range{
 constructor(length,initial,done){Object.assign(this,{length,initial,done,received:[]});}
 onDataRange(begin,data){this.received.push({begin,data});}
}
const headers=(n,more={})=>({'content-length':String(n),'accept-ranges':'bytes','x-ocr2md-pdf-version':version,...more});
const fake=({fails=0,badVersion=false,small=false,wait=false}={})=>{
 let count=0,aborted=0;
 const batches=[];
 const fetchImpl=async (url,options)=>{
  if(options.method==='HEAD')return new Response(null,{headers:headers(small?500:length)});
  const parts=new URL(url).searchParams.get('batch').split(',').map(p=>p.split('-').map(Number));
  batches.push(parts);count++;
  if(wait)return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>{aborted++;reject(Error('abort'));},{once:true}));
  if(count<=fails)return new Response(null,{status:503});
  const size=parts.reduce((n,[a,b])=>n+b-a,0),data=new Uint8Array(size);let offset=0;
  for(const [a,b] of parts){for(let i=a;i<b;i++)data[offset++]=i%251;}
  return new Response(data,{headers:headers(size,{'content-type':'application/octet-stream','x-ocr2md-pdf-ranges':String(parts.length),'x-ocr2md-pdf-version':badVersion?'b'.repeat(64):version})});
 };
 return {fetchImpl,batches,get count(){return count;},get aborted(){return aborted;}};
};
const waitUntil=async test=>{for(let i=0;i<250;i++){if(test())return;await new Promise(r=>setTimeout(r,10));}throw Error('timed out');};
const controller=new AbortController(),f=fake({fails:1}),progress=[],errors=[];
const o=await prepareV2PdfLoad('http://localhost/pdf?workspace=test',{RangeTransport:Range,signal:controller.signal,fetchImpl:f.fetchImpl,onProgress:x=>progress.push(x),onFailure:e=>errors.push(e)});
assert.equal(o.rangeChunkSize,V2_PDF_CHUNK);assert(o.disableAutoFetch&&o.disableStream&&o.range.done);
o.range.requestDataRange(0,8192);
o.range.requestDataRange(16384,24576);
o.range.requestDataRange(32768,32768+1024*1024+100);
await waitUntil(()=>o.range.received.length===3);
assert(f.batches.some(b=>b.length>=2));assert(f.count>=2);assert.equal(errors.length,0);
for(const r of o.range.received)for(let i=0;i<r.data.length;i++)assert.equal(r.data[i],(r.begin+i)%251);
assert.equal(progress.at(-1).loaded,8192*2+1024*1024+100);
controller.abort();
const bad=fake({badVersion:true}),errs=[];
const b=await prepareV2PdfLoad('http://localhost/pdf',{RangeTransport:Range,signal:new AbortController().signal,fetchImpl:bad.fetchImpl,onFailure:e=>errs.push(e)});
b.range.requestDataRange(0,8192);await waitUntil(()=>errs.length);
assert.equal(bad.count,1);assert.equal(b.range.received.length,0);assert.match(errs[0].message,/版本/);
const delayed=fake({wait:true}),abort=new AbortController(),cancelErrors=[];
const d=await prepareV2PdfLoad('http://localhost/pdf',{RangeTransport:Range,signal:abort.signal,fetchImpl:delayed.fetchImpl,onFailure:e=>cancelErrors.push(e)});
d.range.requestDataRange(0,8192);await waitUntil(()=>delayed.count);abort.abort();await waitUntil(()=>delayed.aborted);
assert.equal(cancelErrors.length,0);assert.equal(d.range.received.length,0);
const small=fake({small:true});
const so=await prepareV2PdfLoad('http://localhost/pdf',{RangeTransport:Range,signal:new AbortController().signal,fetchImpl:small.fetchImpl});
assert.equal(so.range,undefined);assert.equal(so.rangeChunkSize,262144);
console.log('WP08C_TRANSPORT_PASS batch/order/exact byte/retry/version/cancel/small');
