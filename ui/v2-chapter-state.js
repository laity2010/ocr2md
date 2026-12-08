/** WP11E: chapter decisions belong to the document's StateField.
 * Persist only non-default (unchecked) headings, by stable block ID and
 * current block-local line offset. Positions are derived, never identities.
 */
import {StateField,StateEffect,MapMode,Text} from '@codemirror/state';
import {invertedEffects} from '@codemirror/commands';
import {createMdLineIndex} from './v2-md-line-index.js';
import {composeOwnedSource,logicalTextRows} from './v2-block-source.js';
import {legacyChapterMarker,planChapterFiles} from './v2-chapter-boundary.js';

export const emptyChapterState=Object.freeze([]);
const key=row=>row.logical_id+'/'+row.line_offset;
const normalize=rows=>Object.freeze(rows.sort((a,b)=>a.logicalId-b.logicalId||a.lineOffset-b.lineOffset)
  .map(r=>Object.freeze({logicalId:r.logicalId,lineOffset:r.lineOffset})));
export function stateFromRows(rows){
  return normalize(rows.flatMap(r=>{
    const offsets=JSON.parse(r.chapterState??'[]');
    if(!Array.isArray(offsets)||offsets.some((n,i)=>!Number.isSafeInteger(n)||n<0||(i&&offsets[i-1]>=n)))
      throw Error('Invalid persisted chapter state');
    return offsets.map(lineOffset=>({logicalId:r.logicalId,lineOffset}));
  }));
}
export function stateToRows(rows,state){
  const byId=new Map();
  for(const r of state){if(!byId.has(r.logicalId))byId.set(r.logicalId,[]);byId.get(r.logicalId).push(r.lineOffset);}
  return rows.map(r=>({...r,chapterState:JSON.stringify(byId.get(r.logicalId)??[])}));
}
export function snapshotChapterRows(rows,snapshot){
  const values=snapshot.chapterStates??[];
  if(!Array.isArray(values))throw Error('Invalid chapter snapshot');
  const ids=new Set(rows.map(r=>r.logicalId)),map=new Map();
  for(const r of values){
    if(!ids.has(r.logicalId)||map.has(r.logicalId)||typeof r.chapterState!=='string')throw Error('Invalid chapter block');
    map.set(r.logicalId,r.chapterState);
  }
  const result=rows.map(r=>({...r,chapterState:map.get(r.logicalId)??'[]'}));
  stateFromRows(result);return result;
}
export function validateChapterState(index,state){
  const seen=new Set();
  for(const r of state){
    const row=index.atBlockLine(r.logicalId,r.lineOffset);
    if(!row||row.line_type!=='title'||seen.has(key(row)))throw Error('Chapter state does not identify a title');
    seen.add(key(row));
  }
  return state;
}
export function toggleChapter(index,state,ref,checked){
  const row=index.resolve(ref);
  if(!row||row.line_type!=='title'||typeof checked!=='boolean')throw Error('章节标题已经变化，请重新选择');
  if(index.rows.find(r=>r.line_type==='title')===row)throw Error('首个标题必须作为章节起点');
  const match=r=>r.logicalId===row.logical_id&&r.lineOffset===row.line_offset;
  const exists=state.some(match);
  if(exists===!checked)return state;
  return normalize(checked?state.filter(r=>!match(r)):[...state,{logicalId:row.logical_id,lineOffset:row.line_offset}]);
}
export function migrateChapterSnapshot(created,snapshot){
  const raw=snapshotChapterRows(logicalTextRows(created.source,created.blocks),snapshot);
  const index=createMdLineIndex(Text.of(created.source.split('\n')),created.blocks);
  if(snapshot.chapterStateSchema===1){
    const state=validateChapterState(index,stateFromRows(raw));
    return {created,raw,state,removed:0};
  }
  // Only formerly effective, exact, adjacent, same-block commands are
  // removed. Non-title/fenced/malformed/unrelated comments stay intact.
  const removed=new Set(),decisions=[];
  const counts=new Map();
  for(const row of index.rows){
    if(row.line_type!=='title')continue;
    const mark=legacyChapterMarker(index,row);
    if(!mark)continue;
    removed.add(mark.row.source_line);
    const prior=counts.get(row.logical_id)??0;
    counts.set(row.logical_id,prior+1);
    if(!mark.independent)decisions.push({logicalId:row.logical_id,lineOffset:row.line_offset-prior-1});
  }
  if(!removed.size)return {created,raw,state:emptyChapterState,removed:0};
  const cleaned=composeOwnedSource(raw.map(r=>({...r,markdownText:index.forBlock(r.logicalId)
    .filter(l=>!removed.has(l.source_line)).map(l=>l.md_line+'\n').join('')})));
  const nextIndex=createMdLineIndex(Text.of(cleaned.source.split('\n')),cleaned.blocks);
  const state=validateChapterState(nextIndex,normalize(decisions));
  const before=planChapterFiles(index,created.source).files;
  const after=planChapterFiles(nextIndex,cleaned.source,'000',state).files;
  if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Chapter migration would change export');
  return {created:cleaned,raw,state,removed:removed.size};
}
export function mapChapterState(state,oldIndex,newIndex,changes,{moved=false}={}){
  if(!state.length)return state;
  const next=[],seen=new Set();
  for(const r of state){
    const old=oldIndex.atBlockLine(r.logicalId,r.lineOffset);
    if(!old||old.line_type!=='title')throw Error('Invalid previous chapter anchor');
    let row=null;
    if(moved){
      // Whole-document drag uses stable logical IDs. Only trailing group LF
      // can be adjusted; require the actual heading text to remain identical.
      const target=newIndex.atBlockLine(r.logicalId,r.lineOffset);
      if(target?.md_line===old.md_line)row=target;
    }else{
      // Track the original first character, not the shifting line number.
      // If it was replaced (e.g. rename including #), use its surviving LF
      // only when the replacement contains no new LF at that heading.
      const pos=changes.mapPos(old.from,1,MapMode.TrackAfter);
      if(pos!==null)row=newIndex.atOffset(pos);
      else {
        let ambiguous=false;
        changes.iterChanges((from,to,_a,_b,inserted)=>{
          if(from<old.to&&to>old.from&&inserted.lines>1)ambiguous=true;
        });
        const end=changes.mapPos(old.textTo,1,MapMode.TrackAfter);
        if(!ambiguous&&end!==null)row=newIndex.atOffset(end);
      }
    }
    if(row?.logical_id===r.logicalId&&row.line_type==='title'&&!seen.has(key(row))){
      next.push({logicalId:row.logical_id,lineOffset:row.line_offset});seen.add(key(row));
    }
  }
  const result=normalize(next);
  return JSON.stringify(result)===JSON.stringify(state)?state:result;
}
/** Register in the SAME CM6 EditorState, after the structure field. */
export function chapterStateExtension({structureField,isOwned,isMove}){
  const effect=StateEffect.define();
  const field=StateField.define({
    create:()=>emptyChapterState,
    update(value,tr){
      const explicit=tr.effects.find(e=>e.is(effect));
      if(explicit)return explicit.value;
      if(!isOwned()||!tr.docChanged||!value.length)return value;
      const old=createMdLineIndex(tr.startState.doc,tr.startState.field(structureField));
      const next=createMdLineIndex(tr.newDoc,tr.state.field(structureField));
      return mapChapterState(value,old,next,tr.changes,{moved:isMove(tr)});
    }
  });
  const history=invertedEffects.of(tr=>isOwned()&&(tr.docChanged||tr.effects.some(e=>e.is(effect)))?
    [effect.of(tr.startState.field(field))]:[]);
  return {field,effect,extensions:[field,history]};
}
