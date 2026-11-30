/** Minimal first-class Frame API: Dockview shell, no CMD/SQL/Media reads or writes. */
import {createDockview,themeAbyss} from 'dockview';
import {mountReadOnly,mountComparisons,reviewCheck} from '../transm/panes.js';
import {createAdoptionSession} from '../translation/adoption-session.js';
import {mountMarkdownPane} from '../transm/markdown-pane.js';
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
function blankPane(name,onModuleChange,resources,onLocate,onSelection,onAll,onAdopt){
  const element=document.createElement('div');
  let owned=null;
  if(name==='outline'){
    element.className='ocr-outline-pane';
    // The AG-owned module strip stays with the grid.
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
    owned=()=>{const resource=mountEmptyGrid(grid,picker,onLocate);resources.grid=resource;return resource;};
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
    const all=reviewCheck('全部','全部','显示全部最终原句；默认只显示校正分歧');
    resources.all=all.querySelector('input');resources.all.addEventListener('change',()=>onAll(resources.all.checked));
    bar.append(select,actions,all);element.append(bar);
    const body=document.createElement('div');body.className='ocr-cm-source frame-editor v2-source-session';
    body.id='editor';
    element.append(body);owned=()=>{const resource=mountReadOnly(body,onSelection);resources.source=resource;return resource;};
  }else if(name==='preview'){
    owned=()=>{const resource=mountMarkdownPane(element,onLocate);resources.preview=resource;return resource;};
  }else if(name==='comparison'){
    element.className='transm-comparison-stack';
    owned=()=>{const resource=mountComparisons(element,onAdopt);resources.comparison=resource;return resource;};
  }else throw Error('Unknown Frame pane '+name);
  return {element,init(){if(owned)this.resource=owned();},layout(){this.resource?.layout();},
    dispose(){this.resource?.dispose();}};
}

function addPanel(dockview,id,component,title,position){
  const panel=dockview.addPanel({id,component,title,...(position?{position}:{})});
  panel.group.header.hidden=true;panel.group.relayout();return panel;
}
// AI comparison left; source, Markdown reading pane and AG stacked right.
export function createFrameWorkspace(container,{onModuleChange=()=>{}}={}){
  const resources={};
  let comparison=null,session=null,visible=null,active=null,all=false,sized=false;
  function showLine(line,scroll=false,previewScroll=true){
    active=line?.id??null;resources.source?.select(line,scroll);
    resources.comparison?.show(comparison,line,session);
    resources.preview?.select(line,previewScroll);
  }
  const onLocate=id=>{const line=visible?.byLine.get(id);if(line)showLine(line,true);};
  const onSelection=pos=>showLine(visible?.at(pos));
  function render(previous,local=false){
    const old=visible;visible=session?.project(all)??null;
    const before=local?old?.byLine.get(previous):null,after=local?visible?.byLine.get(previous):null;
    if(before&&after)resources.source?.replaceText(before.from,before.to,visible.text.slice(after.from,after.to));
    else resources.source?.setText(visible?.text??'',{numbers:visible?.numbers??[]});
    resources.preview?.setProjection(visible);
    resources.all.checked=all;resources.all.disabled=!comparison;
    const line=visible?.byLine.get(previous)??visible?.lines.find(l=>l.id>=previous)??visible?.lines.at(-1);
    showLine(previous==null?visible?.lines[0]:line,!local,!local);
  }
  function onAll(checked){if(!comparison)return;const previous=active;all=checked;render(previous);}
  function onAdopt(ai,checked){if(active!==null&&session?.adopt(active,ai,checked))render(active,true);}
  const dockview=createDockview(container,{theme:themeAbyss,
    createComponent:({name})=>blankPane(name,onModuleChange,resources,onLocate,onSelection,onAll,onAdopt)});
  const source=addPanel(dockview,'source','source','最终原句');
  addPanel(dockview,'comparison','comparison','AI 比较',{referencePanel:source,direction:'left'});
  const grid=addPanel(dockview,'outline','outline','翻译表',{referencePanel:source,direction:'below'});
  const preview=addPanel(dockview,'preview','preview','MD 预览',{referencePanel:source,direction:'below'});
  function activate(){
    const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;
    dockview.layout(w,h);
    if(!sized){source.api.setSize({width:Math.round(w*.4)});grid.api.setSize({height:Math.round(h*.30)});preview.api.setSize({height:Math.round(h*.30)});sized=true;}
    resources.comparison?.layout();resources.source?.layout();resources.preview?.layout();
  }
  return Object.freeze({setTransmRows(rows,next=null){
    const previous=active;if(next!==comparison)session=next?createAdoptionSession(next):null;comparison=next;if(!next)all=false;
    resources.comparison?.sync(next?.aiIDs??[]);
    resources.grid?.setTransmRows(rows);
    render(previous);
    activate();
  },activate,dispose(){dockview.dispose();}});
}
