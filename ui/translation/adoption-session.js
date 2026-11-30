import {correctionChanges} from './correction-diff.js';
import {EditorState,StateEffect,StateField} from '@codemirror/state';
import {history,invertedEffects,isolateHistory,undo,redo,undoDepth,redoDepth} from '@codemirror/commands';

// Same native CM6 effect/history mechanism as Sentence state's review-session.
// Saved marks are the checkpoint; live state is solely the CM6 StateField.
const setChoices=StateEffect.define();
const choicesField=StateField.define({create:()=>new Map(),update(value,tr){
 for(const e of tr.effects)if(e.is(setChoices)){
  value=new Map(value);
  for(const [key,ai] of e.value.changes)if(ai===null)value.delete(key);else value.set(key,ai);
 }
 return value;
}});
const key=(line,sentence)=>line+':'+sentence;
export function createAdoptionSession(comparison,{rows=[],revision=null,save=null,report=()=>{},delay=850,
 timers={set:(fn,ms)=>setTimeout(fn,ms),clear:id=>clearTimeout(id)}}={}){
 const identities=new Map(),initial=new Map();
 for(const r of rows){
  if(r.stale)continue;
  const k=key(r.source_line,r.sentence_index);
  identities.set(k,{source_line:r.source_line,sentence_index:r.sentence_index,fingerprint:r.fingerprint});
  if(r.adopted_corrected===1){
   if(initial.has(k))throw Error('校正采用标记冲突');
   initial.set(k,r.AI_ID);
  }
 }
 const base=new Map(initial);
 let cm=EditorState.create({doc:'',extensions:[choicesField.init(()=>initial),history(),
  invertedEffects.of(tr=>tr.effects.filter(e=>e.is(setChoices)).map(e=>setChoices.of({
   line:e.value.line,changes:e.value.changes.map(([k])=>[k,tr.startState.field(choicesField).get(k)??null])
  })))
 ]});
 let timer=null,inflight=null,disposed=false;
 const choices=()=>cm.field(choicesField);
 const current=k=>choices().get(k)??null;
 function eligible(id,ai){
  return (comparison.byLine.get(id)?.sentences??[]).filter(s=>comparison.resolveSentence(id,s.sentence_index,ai).kind==='adopted');
 }
 function state(id,ai){
  const candidates=eligible(id,ai);
  const chosen=candidates.filter(s=>current(key(id,s.sentence_index))===ai).length;
  return {enabled:candidates.length>0,checked:chosen>0&&chosen===candidates.length,indeterminate:chosen>0&&chosen<candidates.length};
 }
 function dirty(){
  return [...identities].filter(([k])=>current(k)!==(base.get(k)??null)).map(([k,id])=>({k,change:{...id,field:'adopted_corrected',AI_ID:current(k)}}));
 }
 const pending=()=>Boolean(save&&(inflight||dirty().length));
 function clear(){if(timer!==null){timers.clear(timer);timer=null;}}
 function schedule(){
  clear();if(disposed||!save)return;
  if(pending())timer=timers.set(()=>{timer=null;void writeOne();},delay);
  else report('✓ 校正采用与已保存标记一致','ok');
 }
 function writeOne(){
  if(disposed)return Promise.resolve(false);
  if(inflight)return inflight;
  const batch=dirty().slice(0,1000);
  if(!batch.length||!save)return Promise.resolve(true);
  report('正在保存 '+batch.length+' 句采用标记…','info');
  const running=Promise.resolve().then(()=>save(revision,batch.map(x=>x.change))).then(ack=>{
   revision=ack.adoption_revision;
   for(const {k,change} of batch)if(change.AI_ID===null)base.delete(k);else base.set(k,change.AI_ID);
   report(dirty().length?'● 校正采用有新修改 · 待保存':'✓ 校正采用已保存',dirty().length?'warning':'ok');
   return true;
  }).catch(error=>{
   report('● 校正采用尚未确认保存：'+error.message+' · 内存及撤销历史保留，请点击全局保存重试','error');return false;
  });
  inflight=running;
  void running.then(ok=>{
   if(inflight===running)inflight=null;
   if(ok&&!disposed&&dirty().length&&timer===null)schedule();
  });
  return running;
 }
 function changed(){if(save){report(pending()?'● 校正采用待保存':'✓ 校正采用与已保存标记一致',pending()?'warning':'ok');schedule();}}
 function adopt(id,ai,checked){
  const candidates=eligible(id,ai);
  if(!candidates.length||disposed)return false;
  const selected=new Set(candidates.map(s=>key(id,s.sentence_index))),changes=[];
  for(const s of comparison.byLine.get(id).sentences){
   const k=key(id,s.sentence_index),previous=current(k);
   // Preserve inactive marks on now-consensus sentences; do not override
   // consensus or non-translatable content.
   const disputable=comparison.aiIDs.some(a=>comparison.resolveSentence(id,s.sentence_index,a).kind==='adopted');
   if(!disputable)continue;
   const next=checked?(selected.has(k)?ai:null):selected.has(k)&&previous===ai?null:previous;
   if(next!==previous)changes.push([k,next]);
  }
  if(!changes.length)return false;
  cm=cm.update({effects:setChoices.of({line:id,changes}),annotations:isolateHistory.of('full')}).state;
  changed();return true;
 }
 return Object.freeze({state,adopt,project:all=>comparison.projectFinal(all,choices()),finalOutput:()=>comparison.finalOutput(choices()),
  depth:()=>({undo:undoDepth(cm),redo:redoDepth(cm)}),revision:()=>revision,pending,
  history(direction){
   if(disposed)return null;
   let tr;const command=direction==='undo'?undo:redo;
   if(!command({state:cm,dispatch:t=>{tr=t;}}))return null;
   cm=tr.state;const effect=tr.effects.find(e=>e.is(setChoices));
   if(!effect)throw Error('缺少采用历史 effect');
   changed();return effect.value.line;
  },
  async flush(){
   clear();
   while(pending()){
    if(!await writeOne())return false;
    clear();
   }
   return true;
  },
  dispose(){clear();disposed=true;}
 });
}

// The old and new projections share immutable sentence identities.
// One atomic CM6 transaction in OLD projected UTF-16 coordinates.
export function adoptionChanges(before,after){
 if(before.id!==after.id||before.sentences.length!==after.sentences.length)
  throw Error('采用投影句身份不一致');
 return before.sentences.flatMap((sentence,i)=>{
  const next=after.sentences[i];
  if(sentence.source_line!==next.source_line||sentence.sentence_index!==next.sentence_index)
   throw Error('采用投影句身份不一致');
  return correctionChanges(sentence.text,next.text,sentence.from);
 });
}
