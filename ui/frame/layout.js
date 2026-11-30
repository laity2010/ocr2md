/** Minimal first-class Frame API: Dockview shell, no CMD/SQL/Media reads or writes. */
import {createDockview,themeAbyss} from 'dockview';
import {EditorState} from '@codemirror/state';
import {EditorView,lineNumbers,Decoration} from '@codemirror/view';
import {StateEffect,StateField} from '@codemirror/state';
import {markdown,markdownLanguage} from '@codemirror/lang-markdown';
import {syntaxHighlighting} from '@codemirror/language';
import {oneDarkHighlightStyle} from '@codemirror/theme-one-dark';
import {obsidianMarkdown} from '../obsidian-markdown.js';
import {obsidianSourceSyntax} from '../obsidian-source-syntax.js';
import {obsidianHeadingMarkers} from '../obsidian-heading-markers.js';
import {AllCommunityModule,ModuleRegistry,createGrid,themeQuartz} from 'ag-grid-community';
import 'dockview/dist/styles/dockview.css';
import '../workspace.css';
import '../outline-grid.css';
import {EnumCheckboxFilter} from '../enum-checkbox-filter.js';
import '../ag-enum-filter-shared.css';
import '../settings-module.css';
import '../transm/layout.css';
ModuleRegistry.registerModules([AllCommunityModule]);
const agTheme=themeQuartz.withParams({accentColor:'#569d79',selectedRowBackgroundColor:'rgba(235,163,82,.18)',backgroundColor:'#2f383e',
  foregroundColor:'#d3c6aa',headerBackgroundColor:'#272f34',headerTextColor:'#d3c6aa',
  borderColor:'#525c62',fontFamily:'"OCR2MD Sarasa",monospace',fontSize:13,spacing:3});

const setFocus=StateEffect.define();
const focusField=StateField.define({create:()=>Decoration.none,update(value,tr){
  if(tr.docChanged)value=Decoration.none;
  for(const e of tr.effects)if(e.is(setFocus))value=e.value==null?Decoration.none:Decoration.set([Decoration.line({class:'ocr-sb-active-line'}).range(tr.state.doc.lineAt(e.value).from)]);
  return value;
},provide:f=>EditorView.decorations.from(f)});
function mountSource(host,onSelection){
  let syncing=false;
  const editor=new EditorView({state:EditorState.create({doc:'',extensions:[
    EditorState.readOnly.of(true),EditorView.editable.of(false),lineNumbers(),EditorView.lineWrapping,
    EditorState.lineSeparator.of('\n'),markdown({base:markdownLanguage}),obsidianMarkdown,syntaxHighlighting(oneDarkHighlightStyle,{fallback:true}),obsidianSourceSyntax,obsidianHeadingMarkers,focusField,
    EditorView.updateListener.of(u=>{if(u.selectionSet&&!syncing){const pos=u.state.selection.main.head;queueMicrotask(()=>{if(editor.state.selection.main.head===pos)onSelection?.(pos);});}}),
  ]}),parent:host});
  return {dispose:()=>editor.destroy(),layout:()=>editor.requestMeasure(),setText(text){
    if(editor.state.doc.toString()===text)return;
    syncing=true;try{editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:text},selection:{anchor:0}});}finally{syncing=false;}
  },highlight(pos){editor.dispatch({effects:setFocus.of(pos)});},locate(pos){syncing=true;try{editor.dispatch({selection:{anchor:pos},effects:EditorView.scrollIntoView(pos,{y:'center'})});}finally{syncing=false;}}};
}
// Actual transm records, not a pivot or a reconstructed translation.
const transmColumns=[
  {field:'source_line',headerName:'MDLine',pinned:'left',width:100},
  {field:'sentence_index',headerName:'句序',width:72},
  {field:'AI_ID',headerName:'AI_ID',width:105,filter:EnumCheckboxFilter,suppressHeaderMenuButton:true,suppressHeaderFilterButton:false},
  {field:'corrected',headerName:'corrected',minWidth:260,flex:1,tooltipField:'corrected',cellStyle:{whiteSpace:'pre'}},
  {field:'translated',headerName:'translated',minWidth:260,flex:1,tooltipField:'translated',cellStyle:{whiteSpace:'pre'}},
  {field:'stale',headerName:'状态',width:100,valueFormatter:({value})=>value?'旧指纹':'当前'},
  {field:'target_language',headerName:'target_language',width:145},
  {field:'fingerprint',headerName:'fingerprint',width:165},
  {field:'task_id',headerName:'task_id',width:165},
  {field:'result_sha256',headerName:'result_sha256',width:165},
];
const sentenceKey=r=>r.source_line+':'+r.sentence_index;
const gridKey=r=>r.fingerprint?JSON.stringify([r.source_line,r.sentence_index,r.fingerprint,r.AI_ID,r.target_language]):sentenceKey(r);
function mountEmptyGrid(host,picker,onLocate){
  const columnDefs=[
    {field:'pbs',headerName:'PBS',width:115},
    {field:'usable',headerName:'可用',width:72},
    {field:'type',headerName:'类型',width:95},
    {field:'content',headerName:'文本块',flex:1},
  ];
  const grid=createGrid(host,{theme:agTheme,headerHeight:33,rowHeight:35,
    suppressNoRowsOverlay:true,overlayNoRowsTemplate:' ',
    defaultColDef:{editable:false,resizable:true,sortable:false,suppressMovable:true},
    getRowId:({data})=>gridKey(data),
    columnDefs,rowData:[],onRowClicked:({data})=>{if(data&&!data.stale)onLocate(data.source_line);},rowSelection:{mode:'singleRow',checkboxes:false,enableClickSelection:true}});
  let active=false;
  return {dispose(){grid.destroy();},layout:()=>{},setTransmRows(rows){
    const next=rows!==null;
    if(active!==next){
      grid.setFilterModel(null);grid.deselectAll();
      grid.setGridOption('columnDefs',next?transmColumns:columnDefs);active=next;
      picker.replaceChildren(...(next?[new Option('翻译表','transm')]:[new Option('空白框架','frame'),new Option('全局设置','settings')]));
      picker.value=next?'transm':'frame';picker.disabled=!next;picker.title=next?'':'空白框架 AG 模块切换不可用';
    }
    grid.setGridOption('rowData',rows??[]);
  }};
}
function reviewCheck(text,aria,reason){
  const label=document.createElement('label');label.className='sentence-review-check';label.title=reason;
  const input=document.createElement('input');input.type='checkbox';input.disabled=true;input.setAttribute('aria-label',aria);
  label.append(input,document.createTextNode(text));return label;
}
function blankPane(name,onModuleChange,registerGrid,registerSource,onLocate,onSelection,aiLabel){
  const element=document.createElement('div');
  let owned=null;
  if(name==='outline'){
    element.className='ocr-outline-pane';
    // The AG-owned module strip stays in the grid pane, not the global status.
    const bar=document.createElement('div');bar.className='ocr-ag-toolbar';
    bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','AG 表工具栏');
    const label=document.createElement('span');label.className='ocr-ag-toolbar-label';label.textContent='AG 表';
    const picker=document.createElement('select');picker.className='ocr-ag-module-select';
    picker.setAttribute('aria-label','选择模块');
    picker.add(new Option('空白框架','frame'));
    picker.add(new Option('全局设置','settings'));
    // Frame is intentionally a blank shell: AG does not navigate modules.
    // The single settings.json remains in the independent source navigation.
    picker.value='frame';picker.disabled=true;
    picker.title='空白框架 AG 模块切换不可用';
    bar.append(label,picker);element.append(bar);
    const grid=document.createElement('div');grid.className='ocr-outline-grid';
    element.append(grid);
    owned=()=>{const resource=mountEmptyGrid(grid,picker,onLocate);registerGrid(resource);return resource;};
  }else if(name==='source'){
    element.className='ocr-source-pane ocr-source-file-source sentence-pane';
    const bar=document.createElement('div');bar.className='ocr-source-file-toolbar';
    const select=document.createElement('select');select.className='ocr-source-file-select';
    select.setAttribute('aria-label','源码文件导航');
    const placeholder=new Option('选择源码文件…','');placeholder.disabled=true;
    select.add(placeholder);
    const group=document.createElement('optgroup');group.label='全局设置';
    group.append(new Option('settings.json','settings'));
    select.append(group);
    select.value='';
    select.addEventListener('change',()=>{if(['settings','transm'].includes(select.value))onModuleChange?.(select.value);});
    const actions=document.createElement('div');actions.className='ocr-source-undo-redo';
    actions.setAttribute('role','group');actions.setAttribute('aria-label','源码撤销与重做');
    const undo=document.createElement('button');undo.type='button';undo.id='undo';
    undo.textContent='↶';undo.setAttribute('aria-label','撤销');undo.title='没有绑定文档';undo.disabled=true;
    const redo=document.createElement('button');redo.type='button';redo.id='redo';
    redo.textContent='↷';redo.setAttribute('aria-label','重做');redo.title='没有绑定文档';redo.disabled=true;
    actions.append(undo,redo);
    bar.append(select,actions,reviewCheck('全部','全部','WP07E2 将接入筛选'));element.append(bar);
    const body=document.createElement('div');body.className='ocr-cm-source frame-editor v2-source-session';
    body.id='editor';
    element.append(body);owned=()=>{const resource=mountSource(body,onSelection);registerSource(resource);return resource;};
  }else if(aiLabel!==undefined){
    element.className='ocr-source-pane ocr-source-file-source sentence-pane';
    element.dataset.aiPane=aiLabel;
    const bar=document.createElement('div');bar.className='ocr-source-file-toolbar';
    const title=document.createElement('span');title.className='sentence-engine-label';title.textContent=aiLabel||'AI 比较';
    bar.append(title,reviewCheck('采用','采用 '+(aiLabel||'AI'),'WP07E3 将接入仲裁'));
    const body=document.createElement('div');body.className='ocr-cm-source frame-editor v2-source-session';
    element.append(bar,body);owned=()=>mountSource(body);
  }else throw Error('Unknown Frame pane '+name);
  return {element,init(){if(owned)this.resource=owned();},layout(){this.resource?.layout();},
    dispose(){this.resource?.dispose();}};
}

function addPanel(dockview,id,component,title,position){
  const panel=dockview.addPanel({id,component,title,...(position?{position}:{})});
  panel.group.header.hidden=true;panel.group.relayout();return panel;
}
// Dockview composition follows lab-sentence c95b739: source above AG,
 // AI panes stacked to the left. Retain the existing grid and navigation.
export function createFrameWorkspace(container,{onModuleChange=()=>{}}={}){
  let gridResource=null,sourceResource=null,comparison=null,active=null,sized=false;
  const aiPanes=[];
  function showLine(line){
    active=line?.sourceLine??null;sourceResource?.highlight(line?.from??null);
    for(const item of aiPanes)item.component.resource?.setText(comparison&&item.id?comparison.candidate(item.id,active):'');
  }
  function onSelection(pos){showLine(comparison?.at(pos));}
  function onLocate(sourceLine){
    const line=comparison?.byLine.get(sourceLine);if(!line)return;
    sourceResource?.locate(line.from);showLine(line);
  }
  const dockview=createDockview(container,{theme:themeAbyss,createComponent:({name})=>{
    const index=name.startsWith('transm-ai-')?Number(name.slice(9)):-1;
    const item=aiPanes[index];
    const component=blankPane(name,onModuleChange,r=>{gridResource=r;},r=>{sourceResource=r;},onLocate,onSelection,item?.id);
    if(item)item.component=component;
    return component;
  }});
  const source=addPanel(dockview,'source','source','原文');
  function syncAI(ids){
    const wanted=ids.length?ids:[''];
    if(JSON.stringify(aiPanes.map(p=>p.id))===JSON.stringify(wanted))return;
    const countChanged=aiPanes.length!==wanted.length;
    while(aiPanes.length>wanted.length){const item=aiPanes.pop();dockview.removePanel(item.panel);}
    for(const [i,id] of wanted.entries()){
      let item=aiPanes[i];
      if(!item){
        const name='transm-ai-'+i;item={id};aiPanes.push(item);
        item.panel=addPanel(dockview,name,name,id||'AI 比较',i?{referencePanel:aiPanes[i-1].panel,direction:'below'}:{referencePanel:source,direction:'left'});
      }else{
        item.id=id;item.component.element.dataset.aiPane=id;
        item.component.element.querySelector('.sentence-engine-label').textContent=id||'AI 比较';
        item.component.element.querySelector('input').setAttribute('aria-label','采用 '+(id||'AI'));
      }
    }
    if(countChanged)sized=false;
  }
  syncAI([]);
  const grid=addPanel(dockview,'outline','outline','章节大纲 · AG',{referencePanel:source,direction:'below'});
  function activate(){
    const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;
    dockview.layout(w,h);
    if(!sized){
      source.api.setSize({width:Math.round(w*.4)});
      grid.api.setSize({height:Math.round(h*.4)});
      const panes=aiPanes;
      // Set from bottom upward, as the three-engine Sentence layout does.
      for(const item of panes.slice(1).reverse())item.panel.api.setSize({height:Math.round(h/panes.length)});
      if(panes.length>1)panes[0].panel.api.setSize({height:Math.round(h/panes.length)});
      sized=true;
    }
  }
  return Object.freeze({setTransmRows(rows,next=null){
    const old=active;comparison=next;syncAI(next?.aiIDs??[]);
    gridResource?.setTransmRows(rows);sourceResource?.setText(next?.text??'');
    const line=next?.byLine.get(old)??next?.lines[0];if(line)onLocate(line.sourceLine);else showLine(null);
    activate();
  },activate,dispose(){dockview.dispose();}});
}
