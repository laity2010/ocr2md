import {correctionChanges} from './correction-diff.js';
// One ephemeral review session per verified comparison snapshot.
// The toolbar acts on the focused MDLine; decisions are stored by sentence.
export function createAdoptionSession(comparison){
 const choices=new Map();
 const key=(line,sentence)=>line+':'+sentence;
 function eligible(id,ai){
  return (comparison.byLine.get(id)?.sentences??[]).filter(s=>comparison.resolveSentence(id,s.sentence_index,ai).kind==='adopted');
 }
 function state(id,ai){
  const candidates=eligible(id,ai);
  const chosen=candidates.filter(s=>choices.get(key(id,s.sentence_index))===ai).length;
  return {enabled:candidates.length>0,checked:chosen>0&&chosen===candidates.length,indeterminate:chosen>0&&chosen<candidates.length};
 }
 function adopt(id,ai,checked){
  const candidates=eligible(id,ai);
  if(!candidates.length)return false;
  if(checked){
   // One AI scheme for this MDLine, with raw fallback for its missing or
   // invalid sentences; never leave an invisible mixture of AI schemes.
   for(const s of comparison.byLine.get(id).sentences)choices.delete(key(id,s.sentence_index));
   for(const s of candidates)choices.set(key(id,s.sentence_index),ai);
  }else for(const s of candidates){
   const k=key(id,s.sentence_index);if(choices.get(k)===ai)choices.delete(k);
  }
  return true;
 }
 return Object.freeze({state,adopt,project:all=>comparison.projectFinal(all,choices),finalOutput:()=>comparison.finalOutput(choices)});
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
