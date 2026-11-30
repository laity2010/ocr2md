import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {createComparison} from '../ui/translation/comparison.js';
import {createAdoptionSession,adoptionChanges} from '../ui/translation/adoption-session.js';
import {correctionChanges} from '../ui/translation/correction-diff.js';
const src=(source_line,sentence_index,raw,translatable=true)=>({source_line,sentence_index,raw,translatable,protected:[]});
const a=(source_line,sentence_index,AI_ID,corrected)=>({source_line,sentence_index,AI_ID,corrected});
test('character edits reconstruct Unicode and preserve unchanged islands in CM6',()=>{
 const raw='😀 Old, unchanged island, bad end.\n',corrected='😀 Newer, unchanged island, good end.\n';
 const cursor=raw.indexOf('island')+2;
 const state=EditorState.create({doc:raw,selection:{anchor:cursor}});
 const changes=correctionChanges(raw,corrected);
 const tr=state.update({changes});
 assert.equal(tr.newDoc.toString(),corrected);
 assert.equal(tr.newSelection.main.head,corrected.indexOf('island')+2);
 assert.ok(changes.every(c=>c.from>=2&&c.to<=raw.length));
 assert.deepEqual(correctionChanges(raw,raw),[]);
 for(const [x,y] of [['abc',''],['','😀'],['a😀z','a🚀z'],['abc','xyz'],['a'.repeat(1200),'b'.repeat(1200)]]){
  assert.equal(EditorState.create({doc:x}).update({changes:correctionChanges(x,y)}).newDoc.toString(),y);
 }
});
test('atomic adoption switch and cancellation change only affected sentences, including later lines and full projection',()=>{
 const fixed=' Unchanged middle sentence with cursor. ';
 const v=createComparison([src(1,0,'# Intro\n',false),src(2,0,'Bad. '),src(2,1,fixed),src(2,2,'Oops.\n\n'),src(3,0,'Later.\n')],[
  a(2,0,'gpt','Better. '),a(2,0,'muse','Fine. '),
  a(2,1,'gpt',fixed),a(2,1,'muse',fixed),
  a(2,2,'gpt','Fixed.\n\n'),a(2,2,'muse','OK.\n\n'),
  a(3,0,'gpt','Last.\n'),a(3,0,'muse','Later.\n')]);
 for(const all of [false,true]){
  const s=createAdoptionSession(v);
  let p=s.project(all),state=EditorState.create({doc:p.text,selection:{anchor:p.text.indexOf('cursor')+3}});
  for(const [ai,checked] of [['gpt',true],['muse',true],['muse',false]]){
   s.adopt(2,ai,checked);const next=s.project(all),changes=adoptionChanges(p.byLine.get(2),next.byLine.get(2));
   assert.ok(changes.every(c=>c.to<=p.byLine.get(2).to));
   const tr=state.update({changes});state=tr.state;
   assert.equal(state.doc.toString(),next.text);
   assert.equal(state.selection.main.head,next.text.indexOf('cursor')+3);
   assert.deepEqual(next.numbers,p.numbers);p=next;
  }
  assert.deepEqual(adoptionChanges(p.byLine.get(2),p.byLine.get(2)),[]);
  assert.throws(()=>adoptionChanges(p.byLine.get(2),p.byLine.get(3)),/身份/);
 }
});
