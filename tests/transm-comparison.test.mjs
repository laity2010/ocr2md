import test from 'node:test';
import assert from 'node:assert/strict';
import {createComparison} from '../ui/translation/comparison.js';
import {createAdoptionSession} from '../ui/translation/adoption-session.js';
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

test('corrected section contains all diff marks, identical raw below, disputed initialization and apostrophe switching',()=>{
 const raw="## Bufet's Alpha\n\n";
 const source=[{source_line:1,sentence_index:0,raw,protected:[],translatable:true}];
 const v=createComparison(source,[{source_line:1,sentence_index:0,AI_ID:'muse',corrected:"## Buffett's Alpha\n\n"},{source_line:1,sentence_index:0,AI_ID:'gemini',corrected:"## Buffett’s Alpha\n\n"},{source_line:1,sentence_index:0,AI_ID:'gpt',corrected:"## Buffett's Alpha\n\n"}]);
 const review=v.reviewDisplay('gemini',1);
 assert.equal(review.text,"校正句\n## Buffett’s Alpha\n\n原句\n## Bufet's Alpha\n\n");
 assert.equal(review.text.slice(review.correctedFrom,review.correctedTo),v.candidate('gemini',1));
 assert.equal(review.text.slice(review.originalFrom),raw);
 assert.deepEqual(review.numbers,[null,1,2,null,1,2,3]);
 assert.equal(review.marks.filter(m=>m.kind==='removed').map(m=>m.text).join(''),"'");
 assert(review.marks.filter(m=>m.kind==='added').every(m=>m.from>=review.correctedFrom&&m.to<=review.correctedTo));
 assert(review.marks.filter(m=>m.kind==='removed').every(m=>m.pos>=review.correctedFrom&&m.pos<=review.correctedTo));
 assert.strictEqual(v.reviewDisplay('gemini',1),review);
 const other=v.reviewDisplay('muse',1);
 assert.equal(other.marks.filter(m=>m.kind==='removed').length,0);
 for(const ai of v.aiIDs){const x=v.reviewDisplay(ai,1);assert.equal(x.text.slice(x.originalFrom),raw);assert(x.marks.filter(m=>m.kind!=='label').every(m=>(m.kind==='removed'?m.pos:m.to)<=x.correctedTo));}
 assert.equal(v.projectFinal(false,new Map([['1:0','gemini']])).text,"## Buffett’s Alpha\n\n");
 // A 2-of-3 majority is not unanimity. A fresh review must start with RAW.
 const ses=createAdoptionSession(v);
 assert.equal(v.disputed.has(1),true);
 assert.equal(v.resolveSentence(1,0).reason,'disputed');
 assert.equal(ses.project(false).text,raw);
 assert.equal(ses.project(true).text,raw);
 for(const ai of v.aiIDs)assert.equal(ses.state(1,ai).checked,false);
 ses.adopt(1,'muse',true);assert.equal(ses.project(false).text,"## Buffett's Alpha\n\n");
 ses.adopt(1,'gemini',true);assert.equal(ses.project(false).text,"## Buffett’s Alpha\n\n");
 ses.adopt(1,'gemini',false);assert.equal(ses.project(false).text,raw);
 const saved=createAdoptionSession(v,{rows:[{source_line:1,sentence_index:0,AI_ID:'gemini',adopted_corrected:1}]});
 assert.equal(saved.project(false).text,"## Buffett’s Alpha\n\n");
 assert.equal(saved.state(1,'gemini').checked,true);assert.equal(saved.pending(),false);
 ses.dispose();saved.dispose();
});
test('review retains the complete original despite missing answers, protected spans, and multi-sentence offsets',()=>{
 const raw='A $x$. B😀!\n';
 const source=[{source_line:1,sentence_index:0,raw:'A $x$. ',protected:[{from:2,to:5,text:'$x$',kind:'math'}],translatable:true},{source_line:1,sentence_index:1,raw:'B😀!\n',protected:[],translatable:true}];
 const a=(AI_ID,sentence_index,corrected)=>({source_line:1,sentence_index,AI_ID,corrected});
 const v=createComparison(source,[a('gpt',0,'AA ⟦P0⟧. '),a('gpt',1,'B!\n'),a('muse',0,'A ⟦P0⟧. ')]);
 const g=v.reviewDisplay('gpt',1),m=v.reviewDisplay('muse',1);
 assert.equal(g.text.slice(g.correctedFrom,g.correctedTo),'AA $x$. B!\n');
 assert.equal(g.text.slice(g.originalFrom),raw);
 assert.deepEqual(g.marks.filter(x=>x.kind==='removed').map(x=>x.text),['😀']);
 assert.equal(m.text.slice(m.correctedFrom,m.correctedTo),'A $x$. 〔缺失句 1〕');
 assert.equal(m.text.slice(m.originalFrom),raw);
 assert.equal(m.marks.filter(x=>x.kind==='removed').length,0);
 assert.deepEqual(m.numbers,[null,1,null,1,2]);
});
