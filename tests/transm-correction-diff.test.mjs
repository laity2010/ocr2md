import test from 'node:test';
import assert from 'node:assert/strict';
import {correctionDiff} from '../ui/translation/correction-diff.js';
test('actual character changes, deletion widgets offsets and unicode',()=>{
 assert.deepEqual(correctionDiff('Heding','Heading'),[{kind:'added',from:2,to:3}]);
 assert.deepEqual(correctionDiff('Bad','Bd'),[{kind:'removed',pos:1,text:'a'}]);
 assert.deepEqual(correctionDiff('A😀x B','A😀y B'),[{kind:'removed',pos:3,text:'x'},{kind:'added',from:3,to:4}]);
 assert.deepEqual(correctionDiff('same','same'),[]);
 assert.deepEqual(correctionDiff('abc',''),[{kind:'removed',pos:0,text:'abc'}]);
 assert.deepEqual(correctionDiff('','😀'),[{kind:'added',from:0,to:2}]);
 assert.deepEqual(correctionDiff('a'.repeat(1100),'b'.repeat(1100)),[{kind:'removed',pos:0,text:'a'.repeat(1100)},{kind:'added',from:0,to:1100}]);
});

import {correctionConsensus} from '../ui/translation/correction-diff.js';
test('four colors within the same sentence; only common edits are agreed',()=>{
 const [a,b]=correctionConsensus('Heding! abc?\n',['Heading abc.\n','Heading abc?\n']);
 assert.deepEqual(a,[
  {kind:'added',from:2,to:3,agreed:true},
  {kind:'removed',pos:7,text:'!',agreed:true},
  {kind:'removed',pos:11,text:'?',agreed:false},
  {kind:'added',from:11,to:12,agreed:false}
 ]);
 assert.deepEqual(b,a.slice(0,2));
});
test('partial character agreement at one insertion slot and deletion offsets',()=>{
 assert.deepEqual(correctionConsensus('A z',['Axy z','Axw z']),[
  [{kind:'added',from:1,to:2,agreed:true},{kind:'added',from:2,to:3,agreed:false}],
  [{kind:'added',from:1,to:2,agreed:true},{kind:'added',from:2,to:3,agreed:false}]
 ]);
 const [a,b]=correctionConsensus('ABCDE',['ADE','ABE']);
 assert.deepEqual(a,[{kind:'removed',pos:1,text:'B',agreed:false},{kind:'removed',pos:1,text:'C',agreed:true}]);
 assert.deepEqual(b,[{kind:'removed',pos:2,text:'C',agreed:true},{kind:'removed',pos:2,text:'D',agreed:false}]);
 assert(correctionConsensus('x y',['xq y','x yq']).flat().every(m=>!m.agreed));
});
test('missing, one voter, unchanged, unicode and bounded diff',()=>{
 assert.equal(correctionConsensus('ab',['axb',undefined])[0][0].agreed,false);
 assert.equal(correctionConsensus('ab',['axb'])[0][0].agreed,false);
 assert.equal(correctionConsensus('ab',['axb','ab'])[0][0].agreed,false);
 assert.deepEqual(correctionConsensus('ab',['a😀b','a😀b'])[0],[{kind:'added',from:1,to:3,agreed:true}]);
 const long='a'.repeat(1100),changed='b'.repeat(1100);
 assert(correctionConsensus(long,[changed,changed]).flat().every(m=>m.agreed));
 assert(correctionConsensus(long,[changed,changed+'c']).flat().every(m=>!m.agreed));
});
