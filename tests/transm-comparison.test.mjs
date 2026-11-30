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
 assert.equal(v.at(v.text.indexOf('#')).id,2);
 assert.throws(()=>createComparison(src,[r('gpt',0,'missing')]));
 assert.throws(()=>createComparison(src,[r('gpt',4,'invalid')]));
 assert.throws(()=>createComparison(src,[r('gpt',0,'A ⟦P0⟧.'),r('gpt',0,'A ⟦P0⟧.')]));
});

test('only same-sentence actual current disagreement, exact MDLine projection and original gutters',()=>{
 const raw=['Same.\n','Typo.\n','Bad.\n\n','One.\n','X. Y.\n','No answer.\n'];
 const src=raw.map((raw,i)=>({source_line:i+1,sentence_index:0,raw,protected:[],translatable:true}));
 src.splice(4,1,{...src[4],raw:'X. '},{...src[4],sentence_index:1,raw:'Y.\n'});
 const r=(source_line,AI_ID,corrected,sentence_index=0,stale=false)=>({source_line,sentence_index,AI_ID,corrected,stale});
 const v=createComparison(src,[
  r(1,'a',raw[0]),r(1,'b',raw[0]),r(2,'a','Fixed.\n'),r(2,'b','Fixed.\n'),
  r(3,'a','Good.\n\n'),r(3,'b',raw[2]),r(4,'a','Two.\n'),r(4,'b','Old.\n',0,true),
  r(5,'a','X. '),r(5,'b','Z. '),r(5,'a','Y.\n',1),r(6,'a',raw[5])
 ]);
 assert.deepEqual([...v.disputed],[3,5]);
 const p=v.project();
 assert.equal(p.text,raw[2]+raw[4]);assert.deepEqual(p.numbers,[3,4,6]);
 assert.deepEqual(p.lines.map(l=>l.id),[3,5]);assert.equal(p.at(raw[2].length).id,5);assert.equal(p.at(p.text.length),null);
 assert.equal(p.lines[1].sourceFrom,raw.slice(0,4).join('').length);
 assert.equal(v.project(true).text,raw.join(''));assert.deepEqual(v.project(true).numbers,[1,2,3,4,5,6,7,8]);
 assert.deepEqual(v.candidateDisplay('b',3).marks,[]);
 const missing=v.candidateDisplay('b',5);assert(missing.text.includes('缺失句 1'));assert(missing.marks.every(m=>m.kind==='removed'?m.pos<=2:m.to<=2));
 assert.equal(createComparison(src,[]).project().text,'');
});

test('consensus is per sentence, missing and historical answers do not vote',()=>{
 const source=[{source_line:1,sentence_index:0,raw:'Heding! abc? ',translatable:true,protected:[]},{source_line:1,sentence_index:1,raw:'Bad.\n',translatable:true,protected:[]}];
 const r=(AI_ID,sentence_index,corrected,stale=false)=>({source_line:1,sentence_index,AI_ID,corrected,stale});
 const v=createComparison(source,[r('gpt',0,'Heading abc. '),r('muse',0,'Heading abc? '),r('old',0,'Heading abc. ',true),r('gpt',1,'Good.\n'),r('muse',1,'Good.\n',true)]);
 assert.deepEqual(v.aiIDs,['gpt','muse']);
 assert.deepEqual(v.candidateDisplay('gpt',1).marks.slice(0,4).map(m=>m.agreed),[true,true,false,false]);
 assert(v.candidateDisplay('gpt',1).marks.slice(4).every(m=>!m.agreed));
 assert.equal(v.candidateDisplay('muse',1).text,'Heading abc? 〔缺失句 1〕');
 assert.deepEqual([...v.disputed],[1]);
});
