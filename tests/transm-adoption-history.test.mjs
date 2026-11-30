import test from 'node:test';
import assert from 'node:assert/strict';
import {createComparison} from '../ui/translation/comparison.js';
import {createAdoptionSession} from '../ui/translation/adoption-session.js';
const fp='a'.repeat(64),rev='b'.repeat(64),r2='c'.repeat(64),r3='d'.repeat(64);
const src=(source_line,sentence_index,raw)=>({source_line,sentence_index,raw,translatable:true,protected:[]});
const row=(source_line,sentence_index,AI_ID,corrected,extra={})=>({source_line,sentence_index,AI_ID,corrected,fingerprint:fp,...extra});
function fixture(){
 const source=[src(1,0,'Bad. '),src(1,1,'Oops.\n'),src(2,0,'Typo.\n')];
 const rows=[row(1,0,'gpt','Better. '),row(1,0,'muse','Fine. '),row(1,1,'gpt','Fixed.\n'),row(1,1,'muse','Okay.\n'),row(2,0,'gpt','Correct.\n'),row(2,0,'muse','Typo.\n')];
 return {source,rows,comparison:createComparison(source,rows)};
}
function clock(){
 let next=0;const jobs=new Map();
 return {timers:{set:(fn,ms)=>{assert.equal(ms,850);jobs.set(++next,fn);return next;},clear:id=>jobs.delete(id)},
  count:()=>jobs.size,tick(){const f=[...jobs.values()];jobs.clear();for(const fn of f)fn();}};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('restore only current corrected marks; native CM6 atomic undo/redo and idle batch',async()=>{
 const {source,rows}=fixture();rows[0].adopted_corrected=1;rows[2].adopted_corrected=1;
 rows[1].adopted_translated=1;rows.push({...rows[0],AI_ID:'stale',stale:true});
 const c=clock(),calls=[];
 const s=createAdoptionSession(createComparison(source,rows),{rows,revision:rev,timers:c.timers,save:async(r,changes)=>{calls.push({r,changes});return {adoption_revision:r2};}});
 assert.equal(s.project(true).text,'Better. Fixed.\nTypo.\n');assert.equal(s.state(1,'gpt').checked,true);
 assert.deepEqual(s.depth(),{undo:0,redo:0});assert.equal(s.pending(),false);assert.equal(c.count(),0);
 s.adopt(1,'muse',true);assert.equal(s.project(true).text,'Fine. Okay.\nTypo.\n');assert.deepEqual(s.depth(),{undo:1,redo:0});
 s.adopt(2,'gpt',true);assert.equal(s.project(true).text,'Fine. Okay.\nCorrect.\n');
 assert.equal(s.history('undo'),2);assert.equal(s.project(true).text,'Fine. Okay.\nTypo.\n');
 assert.equal(s.history('undo'),1);assert.equal(s.project(true).text,'Better. Fixed.\nTypo.\n');
 assert.equal(s.pending(),false);assert.equal(c.count(),0);assert.equal(calls.length,0);
 assert.equal(s.history('redo'),1);assert.equal(s.history('redo'),2);
 assert.equal(calls.length,0);assert.equal(c.count(),1);c.tick();await settle();
 assert.equal(calls.length,1);assert.equal(calls[0].r,rev);
 assert.deepEqual(calls[0].changes.map(x=>[x.source_line,x.sentence_index,x.AI_ID]),[[1,0,'muse'],[1,1,'muse'],[2,0,'gpt']]);
 assert(calls[0].changes.every(x=>x.field==='adopted_corrected'&&x.fingerprint===fp));
 assert.equal(s.pending(),false);assert.equal(s.revision(),r2);assert.deepEqual(s.depth(),{undo:2,redo:0});
 s.dispose();
});
test('editing during an in-flight save preserves newer choices, failure keeps history and explicit retry',async()=>{
 const {rows,comparison}=fixture(),c=clock(),calls=[];let release,fail=false;
 const s=createAdoptionSession(comparison,{rows,revision:rev,timers:c.timers,save:(r,changes)=>{
  calls.push({r,changes});
  if(calls.length===1)return new Promise(resolve=>release=resolve);
  if(fail)return Promise.reject(Error('offline'));
  return Promise.resolve({adoption_revision:r3});
 }});
 s.adopt(1,'gpt',true);c.tick();await settle();assert.equal(calls.length,1);
 s.adopt(1,'muse',true);assert.equal(s.project(true).text,'Fine. Okay.\nTypo.\n');
 release({adoption_revision:r2});await settle();assert(s.pending());assert.equal(s.revision(),r2);
 fail=true;c.tick();await settle();assert.equal(calls.length,2);assert(s.pending());assert.equal(c.count(),0);
 assert.equal(s.history('undo'),1);assert.equal(s.project(true).text,'Better. Fixed.\nTypo.\n');
 assert.equal(s.pending(),false);assert.equal(c.count(),0);
 assert.equal(s.history('redo'),1);fail=false;assert.equal(await s.flush(),true);
 assert.equal(calls.length,3);assert.equal(calls[2].r,r2);assert.equal(s.pending(),false);
 assert.equal(s.history('undo'),1);assert.equal(s.pending(),true);
 assert.equal(await s.flush(),true);assert.equal(s.pending(),false);s.dispose();
});
test('failed explicit save blocks flush without losing marks or undo/redo',async()=>{
 const {rows,comparison}=fixture(),c=clock();let fail=true;
 const s=createAdoptionSession(comparison,{rows,revision:rev,timers:c.timers,save:async()=>{if(fail)throw Error('conflict');return {adoption_revision:r2};}});
 s.adopt(1,'gpt',true);assert.equal(await s.flush(),false);assert.equal(s.pending(),true);assert.equal(c.count(),0);
 assert.equal(s.state(1,'gpt').checked,true);assert.deepEqual(s.depth(),{undo:1,redo:0});
 fail=false;assert.equal(await s.flush(),true);assert.equal(s.pending(),false);assert.equal(s.state(1,'gpt').checked,true);s.dispose();
});
