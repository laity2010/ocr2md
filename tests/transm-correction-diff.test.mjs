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
