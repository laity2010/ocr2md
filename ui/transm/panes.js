import {EditorState,StateField,StateEffect,Compartment} from '@codemirror/state';
import {EditorView,lineNumbers,Decoration,WidgetType} from '@codemirror/view';
import {markdown,markdownLanguage} from '@codemirror/lang-markdown';
import {syntaxHighlighting} from '@codemirror/language';
import {oneDarkHighlightStyle} from '@codemirror/theme-one-dark';
import {obsidianMarkdown} from '../obsidian-markdown.js';
import {obsidianSourceSyntax} from '../obsidian-source-syntax.js';
import {obsidianHeadingMarkers} from '../obsidian-heading-markers.js';
import {createReviewScrollGroup} from './review-scroll.js';
const focus=StateEffect.define();
const focusField=StateField.define({create:()=>Decoration.none,update(value,tr){
 if(tr.docChanged)value=Decoration.none;
 for(const e of tr.effects)if(e.is(focus)){
  if(!e.value){value=Decoration.none;continue;}
  const {from,to}=e.value,doc=tr.state.doc,marks=[];
  for(let n=doc.lineAt(from).number;n<=doc.lineAt(Math.max(from,to-1)).number;n++)marks.push(Decoration.line({class:'ocr-sb-active-line'}).range(doc.line(n).from));
  value=Decoration.set(marks);
 }
 return value;
},provide:f=>EditorView.decorations.from(f)});
const setDiff=StateEffect.define();
class RemovedText extends WidgetType{
 constructor(text,agreed){super();this.text=text;this.agreed=agreed;}
 eq(other){return this.text===other.text&&this.agreed===other.agreed;}
 toDOM(){const el=document.createElement('span');el.className='transm-correction-removed '+(this.agreed?'transm-correction-agreed':'transm-correction-disputed');el.textContent=this.text.replaceAll('\n','↵');el.title=(this.agreed?'一致删除：':'分歧删除：')+this.text;el.setAttribute('aria-label',el.title);return el;}
}
const diffField=StateField.define({create:()=>Decoration.none,update(value,tr){
 if(tr.docChanged)value=Decoration.none;
 for(const e of tr.effects)if(e.is(setDiff)){
  const marks=e.value.map(m=>{
   if(m.kind==='label')return Decoration.line({class:'transm-review-section-label'}).range(m.pos);
   if(m.kind==='removed')return Decoration.widget({widget:new RemovedText(m.text,m.agreed),side:-1}).range(m.pos);
   if(m.kind!=='added')throw Error('未知校译展示标记');
   return Decoration.mark({class:'transm-correction-added '+(m.agreed?'transm-correction-agreed':'transm-correction-disputed'),attributes:{title:m.agreed?'一致增加':'分歧增加'}}).range(m.from,m.to);
  });
  value=Decoration.set(marks,true);
 }
 return value;
},provide:f=>EditorView.decorations.from(f)});
export function mountReadOnly(host,onSelection,scrollGroup=null){
 let syncing=false,disposed=false,originalLabel=null;
 const gutter=new Compartment();
 const editor=new EditorView({state:EditorState.create({doc:'',extensions:[
   EditorState.readOnly.of(true),EditorView.editable.of(false),EditorState.lineSeparator.of('\n'),gutter.of(lineNumbers()),EditorView.lineWrapping,
   markdown({base:markdownLanguage}),obsidianMarkdown,syntaxHighlighting(oneDarkHighlightStyle,{fallback:true}),obsidianSourceSyntax,obsidianHeadingMarkers,focusField,diffField,
   EditorView.updateListener.of(u=>{if(u.selectionSet&&!syncing&&onSelection){const doc=u.state.doc,pos=u.state.selection.main.head;queueMicrotask(()=>{if(!disposed&&editor.state.doc===doc&&editor.state.selection.main.head===pos)onSelection(pos);});}})
 ]}),parent:host});
 const scroller=editor.scrollDOM;
 const scrollPort={
  measure(){
   if(disposed||originalLabel===null||!scroller.clientHeight)return null;
   const top=scroller.scrollTop,max=Math.max(0,scroller.scrollHeight-scroller.clientHeight);
   const original=top+editor.documentTop-scroller.getBoundingClientRect().top+editor.lineBlockAt(originalLabel).top;
   return {top,max,original};
  },
  write(top){if(!disposed)scroller.scrollTop=top;}
 };
 // Same native gesture ownership as the Sentence state's CM6 panes.
 // No interception of touch or wheel default scrolling.
 const gestures=['wheel','touchstart','pointerdown','keydown'];
 const claim=()=>scrollGroup?.claim(scrollPort),onScroll=()=>scrollGroup?.scroll(scrollPort);
 if(scrollGroup){
  scrollGroup.add(scrollPort);
  for(const event of gestures)scroller.addEventListener(event,claim,{passive:true});
  scroller.addEventListener('scroll',onScroll,{passive:true});
 }
 function dispatch(spec){syncing=true;try{editor.dispatch(spec);}finally{syncing=false;}}
 return {setText(text,{numbers,marks,resetScroll=false}={}){
   const effects=[];
   if(numbers!==undefined)effects.push(gutter.reconfigure(lineNumbers({formatNumber:n=>numbers[n-1]==null?'':String(numbers[n-1])})));
   if(marks!==undefined){effects.push(setDiff.of(marks));originalLabel=marks.filter(m=>m.kind==='label').at(-1)?.pos??null;}
   const changed=editor.state.doc.toString()!==text;
   if(changed||effects.length)dispatch({...(changed?{changes:{from:0,to:editor.state.doc.length,insert:text},selection:{anchor:0}}:{}),effects});
   // Request top-of-document scrolling after the new document is installed,
   // so a previous long original section cannot retain the old scroll anchor.
   if(resetScroll)dispatch({selection:{anchor:0},effects:EditorView.scrollIntoView(0,{y:'start'})});
  },
   applyChanges(changes){if(changes.length)dispatch({changes});},
   select(line,scroll=false){const effects=[focus.of(line??null)];if(scroll&&line)effects.push(EditorView.scrollIntoView(line.from,{y:'center'}));dispatch({...(scroll&&line?{selection:{anchor:line.from}}:{}),effects});},
   layout(){editor.requestMeasure();},dispose(){
    disposed=true;
    if(scrollGroup){for(const event of gestures)scroller.removeEventListener(event,claim);scroller.removeEventListener('scroll',onScroll);scrollGroup.remove(scrollPort);}
    editor.destroy();
   }};
}
export function reviewCheck(text,aria,reason){
 const label=document.createElement('label');label.className='sentence-review-check';label.title=reason;
 const input=document.createElement('input');input.type='checkbox';input.disabled=true;input.setAttribute('aria-label',aria);
 label.append(input,document.createTextNode(text));return label;
}
// Stable outer Dockview panel. Reconcile only its child editors, never remove
// or reparent a Dockview group when a book or its AI list changes.
export function mountComparisons(host,onAdopt){
 let panes=new Map();const scrollGroup=createReviewScrollGroup();
 // One legend travels with the first actual AI toolbar on every list change.
 // Use the same classes as CM6 decorations so the swatches cannot drift.
 const legend=document.createElement('div');legend.className='transm-correction-legend';legend.setAttribute('role','group');legend.setAttribute('aria-label','校正颜色图例');
 for(const [kind,state,label] of [['added','agreed','一致增加'],['removed','agreed','一致删除'],['added','disputed','分歧增加'],['removed','disputed','分歧删除']]){
  const item=document.createElement('span');item.className='transm-legend-item';item.title=label;
  const mark=document.createElement('span');mark.className='transm-correction-'+kind+' transm-correction-'+state;mark.textContent=kind==='added'?'+':'−';mark.setAttribute('aria-hidden','true');
  item.append(mark,document.createTextNode(label));legend.append(item);
 }
 function sync(ids){
  const wanted=ids.length?ids:[''];
  for(const [id,pane] of panes)if(!wanted.includes(id)){pane.editor.dispose();pane.element.remove();panes.delete(id);}
  for(const id of wanted){
   if(!panes.has(id)){
    const element=document.createElement('div');element.className='ocr-source-pane ocr-source-file-source sentence-pane';element.dataset.aiPane=id;
    const bar=document.createElement('div');bar.className='ocr-source-file-toolbar';
    const title=document.createElement('span');title.className='sentence-engine-label';title.textContent=id||'AI 比较';
    const check=reviewCheck('采用','采用 '+(id||'AI'),'采用当前 MDLine 的有效非共识校正');
    const input=check.querySelector('input');input.addEventListener('change',()=>onAdopt?.(id,input.checked));
    bar.append(title,check);
    const body=document.createElement('div');body.className='ocr-cm-source frame-editor v2-source-session';
    element.append(bar,body);host.append(element);panes.set(id,{element,input,editor:mountReadOnly(body,undefined,scrollGroup)});
   }
   // Keep DOM order deterministic, without reparenting existing editors.
  }
  const actual=[...host.children];
  if(actual.some((el,i)=>el.dataset.aiPane!==wanted[i]))for(const id of wanted)host.append(panes.get(id).element);
  if(!ids.length)legend.remove();
  else{
   const bar=panes.get(wanted[0]).element.querySelector('.ocr-source-file-toolbar');
   if(legend.parentElement!==bar)bar.insertBefore(legend,bar.querySelector('.sentence-review-check'));
  }
 }
 sync([]);
 return {sync,show(comparison,line,session,locked=false){
  let changed=false;
  for(const [id,pane] of panes){const display=id&&comparison&&line?comparison.reviewDisplay(id,line.id):{text:'',marks:[],numbers:[]};if(pane.display!==display){pane.editor.setText(display.text,{marks:display.marks,numbers:display.numbers,resetScroll:true});pane.display=display;changed=true;}
   const state=id&&line&&session?session.state(line.id,id):{enabled:false,checked:false,indeterminate:false};
   pane.input.disabled=locked||!state.enabled;pane.input.checked=state.checked;pane.input.indeterminate=state.indeterminate;
  }
  if(changed)scrollGroup.reset();
 },
  layout(){for(const pane of panes.values())pane.editor.layout();},
  dispose(){for(const pane of panes.values())pane.editor.dispose();panes.clear();}};
}
