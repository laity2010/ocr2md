import test from 'node:test';
import assert from 'node:assert/strict';
import {createComparison} from '../ui/translation/comparison.js';

const src=(source_line,sentence_index,raw,translatable=true,protectedRanges=[])=>({source_line,sentence_index,raw,translatable,protected:protectedRanges});
const answer=(source_line,sentence_index,AI_ID,corrected,stale=false)=>({source_line,sentence_index,AI_ID,corrected,stale});
const row=(v,l,s=0,ai=null)=>v.resolveSentence(l,s,ai);

test('whole sentence consensus, disputed default, independent manual adoption, no source mutation',()=>{
 const source=[src(1,0,'Heding. '),src(1,1,'Bad.\n\n'),src(2,0,'> untouched\n',false),src(3,0,'Last.')];
 const answers=[answer(1,0,'a','Heading. '),answer(1,0,'b','Heading. '),answer(1,1,'a','Good.\n\n'),answer(1,1,'b','Fine.\n\n'),answer(3,0,'a','Last.'),answer(3,0,'b','Last.')];
 const snapshot=JSON.stringify([source,answers]),v=createComparison(source,answers);
 assert.equal(row(v,1).kind,'consensus');
 assert.equal(row(v,1,1).text,'Bad.\n\n');
 assert.equal(row(v,1,1).reason,'disputed');
 assert.equal(row(v,1,1,'a').kind,'adopted');
 assert.equal(row(v,1,1,'b').text,'Fine.\n\n');
 assert.equal(row(v,1,0,'unknown').text,'Heading. ');
 const choices=new Map([['1:1','b']]);
 const out=v.finalOutput(choices);
 assert.equal(out.text,'Heading. Fine.\n\n> untouched\nLast.');
 assert.equal(out.lines[1].from,'Heading. Fine.\n\n'.length);
 assert.equal(out.lines[1].sourceFrom,'Heding. Bad.\n\n'.length);
 assert.equal(out.lines[1].originalNumber,3);
 for(const l of out.lines)for(const s of l.sentences)assert.equal(out.text.slice(s.from,s.to),s.text);
 assert.equal(v.finalOutput().text,'Heading. Bad.\n\n> untouched\nLast.');
 assert.equal(v.project(true).text,'Heding. Bad.\n\n> untouched\nLast.');
 assert.equal(JSON.stringify([source,answers]),snapshot);
 assert.deepEqual([...choices],[['1:1','b']]);
 assert.equal(row(v,2).reason,'protected');
 assert.equal(row(v,3).reason,'unchanged');
 assert.throws(()=>row(v,99),/身份/);
});

test('missing or stale votes never form consensus, explicit available choice may resolve',()=>{
 const source=[src(1,0,'Typo.\n'),src(2,0,'B.\n'),src(3,0,'C.\n')];
 const v=createComparison(source,[answer(1,0,'a','Fixed.\n'),answer(1,0,'b','Fixed.\n',true),answer(2,0,'b','Bee.\n'),answer(3,0,'a','C.\n'),answer(3,0,'b','C.\n'),answer(1,0,'old','Fixed.\n',true)]);
 assert.equal(row(v,1).reason,'incomplete');
 assert.equal(row(v,1,0,'b').reason,'adoption-unavailable');
 assert.equal(row(v,1,0,'old').text,'Typo.\n');
 assert.equal(row(v,1,0,'a').text,'Fixed.\n');
 assert.equal(row(v,2).text,'B.\n');
 assert.equal(createComparison(source,[answer(1,0,'a','Fixed.\n')]).finalOutput().text,'Typo.\nB.\nC.\n');
 assert.equal(createComparison(source,[]).finalOutput().text,'Typo.\nB.\nC.\n');
 assert.deepEqual(createComparison([],[]).finalOutput(),{text:'',lines:[]});
});

test('protected text is refilled, original indentation and line-break structure are guarded',()=>{
 const source=[src(1,0,'  A $x$.\n\n',true,[{from:4,to:7,text:'$x$',kind:'math'}]),src(2,0,'> note\n',false),src(3,0,'Z.\n')];
 const v=createComparison(source,[answer(1,0,'a','  AA ⟦P0⟧.\n\n'),answer(1,0,'b','  AA ⟦P0⟧.\n\n'),answer(3,0,'a','Z!'),answer(3,0,'b','Z!')]);
 assert.equal(row(v,1).text,'  AA $x$.\n\n');
 assert.equal(row(v,3).reason,'structure-mismatch');
 assert.equal(row(v,3,0,'a').text,'Z.\n');
 const indent=createComparison(source,[answer(1,0,'a','AA ⟦P0⟧.\n\n'),answer(1,0,'b','AA ⟦P0⟧.\n\n')]);
 assert.equal(row(indent,1).text,source[0].raw);
 assert.equal(indent.finalOutput(new Map([['1:0','a']])).text,source.map(r=>r.raw).join(''));
});
