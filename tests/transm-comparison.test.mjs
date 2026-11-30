import test from 'node:test';
import assert from 'node:assert/strict';
import {createComparison} from '../ui/translation/comparison.js';
test('full RAW, MDLine focus, current AI refill and missing sentences',()=>{
 const src=[{source_line:1,sentence_index:0,raw:'A $x$. ',protected:[{from:2,to:5,text:'$x$',kind:'math'}],translatable:true},{source_line:1,sentence_index:1,raw:'B.\n\n',protected:[],translatable:true},{source_line:2,sentence_index:0,raw:'#\n',protected:[{from:0,to:2,text:'#\n',kind:'structure'}],translatable:false}];
 const r=(AI_ID,sentence_index,corrected,stale=false)=>({source_line:1,sentence_index,AI_ID,corrected,stale});
 const v=createComparison(src,[r('gpt',0,'A ⟦P0⟧. '),r('muse',0,'AA ⟦P0⟧. '),r('gpt',1,'Bee.\n\n'),r('old',1,'obsolete',true)]);
 assert.equal(v.text,'A $x$. B.\n\n#\n');assert.deepEqual(v.aiIDs,['gpt','muse']);
 assert.equal(v.candidate('gpt',1),'A $x$. Bee.\n\n');
 assert.equal(v.candidate('muse',1),'AA $x$. 〔缺失句 1〕');
 assert.equal(v.candidate('gpt',2),'#\n');
 assert.equal(v.at(v.text.indexOf('#')).sourceLine,2);
 assert.throws(()=>createComparison(src,[r('gpt',0,'missing')]));
 assert.throws(()=>createComparison(src,[r('gpt',4,'invalid')]));
 assert.throws(()=>createComparison(src,[r('gpt',0,'A ⟦P0⟧.'),r('gpt',0,'A ⟦P0⟧.')]));
});
