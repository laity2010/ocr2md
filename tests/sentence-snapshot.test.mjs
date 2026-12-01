import test from 'node:test';
import assert from 'node:assert/strict';
import {sha256,createMDLineSnapshot,importSnapshot,readV2Snapshot,createSnapshotSession} from '../ui/sentence/snapshot.js';
const canonical=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(canonical).join(',')+']':'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
async function seal(f){f.mdlineSha256=await sha256(canonical({sha256:f.sha256,mdLines:f.mdLines}));return f;}
async function fixture(){
 const texts=['Hello. 😀\n\n','Second.\n\n'];
 const markdown=texts.join('');let from=0,ch=0;const segments=[];
 for(let i=0;i<texts.length;i++){
  const text=texts[i],end=from+text.length,n=Array.from(text).length;
  segments.push({logicalId:i+1,baseBlockId:i+1,parentId:null,logicalOrder:i+1,blockType:'text',p:0,b:i,s:0,startChar:ch,endChar:ch+n,startUtf16:from,endUtf16:end,fragmentSha256:await sha256(text)});from=end;ch+=n;
 }
 const mdLines=[];for(const b of segments){let offset=b.startUtf16;for(const [line_offset,text] of markdown.slice(offset,b.endUtf16).split('\n').slice(0,-1).entries()){const textTo=offset+text.length;mdLines.push({source_line:mdLines.length+1,logical_id:b.logicalId,base_blockid:b.baseBlockId,line_offset,from:offset,to:textTo+1,textTo,type:b.blockType,p:b.p,b:b.b,s:b.s,pbs:'p'+b.p+'b'+b.b+'s'+b.s,level:'',line_type:text?'text':'blank',title_level:null});offset=textTo+1;}}
 return seal({schema:'v2-logical-md/v3',markdown,segments,mdLines,rowCount:2,lengthUtf16:markdown.length,sha256:await sha256(markdown)});
}
test('immutable exact V2 UTF16 source and read-only GET',async()=>{
 const f=await fixture();const s=await importSnapshot(f);
 assert.equal(s.lines.map(b=>b.text+b.eol).join(''),f.markdown);assert(Object.isFrozen(s.lines[0]));
 let calls=0;const out=await readV2Snapshot('/test/书',async(url,opts)=>{calls++;assert.equal(new URL(url,'https://test').searchParams.get('workspace'),'/test/书');assert.equal(opts.method,'GET');assert.equal(opts.credentials,'same-origin');return {ok:true,json:async()=>f};});
 assert.equal(calls,1);assert.equal(out.documentVersion,s.documentVersion);
 f.segments[0].b=9;await assert.rejects(importSnapshot(f),/MDLine/);assert.equal(s.lines.length,4);assert(!("blocks" in s));assert(s.lines.every(l=>!("logicalId" in l)&&!("p" in l)));
});
test('reject drift, duplicate, missing source range and parent cycle',async()=>{
 for(const damage of [f=>f.markdown+='x',f=>f.segments[1].logicalId=1,f=>f.segments[1].startUtf16++,f=>f.segments[0].parentId=1,f=>f.segments[0].fragmentSha256='0'.repeat(64)]){
  const f=await fixture();damage(f);await assert.rejects(importSnapshot(f));
 }
});
test('stale results cannot replace the current snapshot',async()=>{
 let resolve;const f=await fixture(),s=await importSnapshot(f);
 const session=createSnapshotSession({reader:p=>p==='old'?new Promise(r=>resolve=r):Promise.resolve(s)});
 const old=session.load('old');await session.load('new');resolve(null);await old;assert.equal(session.getSnapshot(),s);
 session.invalidate();assert.equal(session.getSnapshot(),null);
});

test('real LF, empty lines, spaces, UTF16 and final EOF are exact',async()=>{
 for(const text of ['', '\n', '\n\n', ' A. 😀 \n\nB. ', 'A\n', 'A\n\n']){
  const s=await createMDLineSnapshot(text);
  assert.equal(s.lines.map(l=>l.text+l.eol).join(''),text);
  assert.equal(s.lines.length,text.length?text.split('\n').length-(text.endsWith('\n')?1:0):0);
  for(const [i,l] of s.lines.entries()){
   assert.equal(l.sourceLine,i+1);assert.equal(l.from,i?s.lines[i-1].to:0);
   assert.equal(text.slice(l.from,l.textTo),l.text);assert.equal(text.slice(l.textTo,l.to),l.eol);
   assert.equal(l.sha256,await sha256(l.text+l.eol));assert(Object.isFrozen(l));
  }
 }
 const f=await fixture();f.schema='v2-logical-md/v2';await assert.rejects(importSnapshot(f),/真实 LF/);
});

test('original type is independent of syntax and blank ownership; reject corrupt metadata',async()=>{
 const f=await fixture();
 f.segments[0].blockType='table_caption';f.mdLines.slice(0,2).forEach(m=>m.type='table_caption');
 f.segments[1].blockType='image_body';f.mdLines.slice(2).forEach(m=>m.type='image_body');
 await seal(f);const s=await importSnapshot(f);
 assert.deepEqual(s.lines.map(l=>l.type),['table_caption','table_caption','image_body','image_body']);
 assert.equal(s.lines[1].ownerLine,1);assert.equal(s.lines[3].ownerLine,3);
 for(const damage of [x=>delete x.mdLines,x=>x.mdLines.pop(),x=>x.mdLines[0].type='text',x=>x.mdLines[0].textTo++,x=>x.mdLines[0].logical_id=2]){
  const bad=structuredClone(f);damage(bad);await assert.rejects(importSnapshot(bad),/MDLine/);
 }
});
