/** Lab-frame composition root: no CMD, SQLite, document, media or settings backend. */
import '../styles.css';
import '../obsidian-everforest.css';
import './frame.css';
import {createFrameWorkspace} from './layout.js';
import {wireSQLGroup,createTransmActions} from '../translation/sql-actions.js';
import {requestTransm,loadTransm} from '../translation/transm-client.js';
import {startFrameAutoUpdate} from './refresh.js';
import {createFrameSettingsIO} from './settings-io.js';
import {frameDirectoryPort} from './directory-port.js';
import {frameWorkspaceIO} from './workspace-io.js';
import {createFrameStatus} from './global-status.js';
import {enhanceNavigationSelect} from '../wcp-navigation-select.js';
const $=id=>document.getElementById(id);
const globalStatus=createFrameStatus($('status'));
const topStatus=(message,kind='info')=>globalStatus.publish(message,kind);
const build=__FRAME_BUILD_VERSION__;
// The displayed badge is immutable for this build. Keep seconds in the
// release identity for auto-update checks, but show year/month/day-hour/minute.
$('build-version').textContent=build.match(/(\d{8}-\d{4})\d{2}$/)?.[1]??build;
let publishedDirectory='';
const io=createFrameSettingsIO(localStorage,'lab-frame',()=>publishedDirectory,
  path=>frameDirectoryPort.browse(path));
function setSize(size){document.documentElement.style.setProperty('--ocr-frame-font-size',size+'px');
  document.documentElement.style.setProperty('--ocr-frame-scale',String(size/16));}
setSize(io.getInitialSize());
const frame=createFrameWorkspace($('workspace'),{onStatus:topStatus,onModuleChange:showModule});
// Main's Tom Select adapter owns the visible control, never a parallel picker.
const frameFileSelect=$('workspace').querySelector('.ocr-source-file-select');
enhanceNavigationSelect(frameFileSelect,{search:true,kind:'files'});
let settings=null,loadingSettings=null,currentModule='frame';
// Only one I/O probe may publish status; switching Settings cancels older
// announcements without touching the shared status or Save component.
let probeGeneration=0,selectedPath='',verifiedPath='',table=null,tableRequest=null;
let startup=true;
const transmActions=createTransmActions(requestTransm,topStatus,ctx=>void refreshTransm(ctx.path,ctx.taskId,{announce:false}));
function openTransmActions(){if(verifiedPath)transmActions.open({path:verifiedPath,taskId:tableRequest?null:table?.taskId??null});}
function wireTransm(select){wireSQLGroup(select,()=>{},{transm:openTransmActions});}
wireTransm(frameFileSelect);
function syncNavigation(){
  for(const select of [frameFileSelect,$('settings-workspace').querySelector('.ocr-source-file-select')]){
    if(!select)continue;
    select.querySelector('optgroup[label="transm"]')?.remove();
    if(verifiedPath){
      const group=document.createElement('optgroup');group.label='transm';
      if(table?.state==='ready')group.append(new Option('翻译表','transm'));
      else{const hint=new Option('导入校译结果（点击组标题）','transm-empty');hint.disabled=true;group.append(hint);}
      select.prepend(group);
    }
    select.value=select===frameFileSelect?(table?.state==='ready'?'transm':''):'settings';
    select.ocrNavigationSelect?.refresh();
  }
}
function clearTable(){tableRequest?.abort();tableRequest=null;table=null;transmActions.close();frame.setTransmRows(null);}
function enterTransm(){
  if(table?.state!=='ready')return;
  currentModule='transm';frame.setTransmRows(table.rows,table.comparison);$('workspace').hidden=false;$('settings-workspace').hidden=true;
  topStatus('✓ 翻译表 · '+table.rows.length+' 条 · 当前 '+table.rows.filter(r=>!r.stale).length+' · 旧指纹 '+table.rows.filter(r=>r.stale).length,'ok');
  syncNavigation();frame.activate();
}
async function refreshTransm(path,taskId=null,{open=false,announce=true}={}){
  if(!path||path!==verifiedPath||path!==selectedPath)return;
  tableRequest?.abort();const controller=new AbortController();tableRequest=controller;
  const current=()=>tableRequest===controller&&path===verifiedPath&&path===selectedPath;
  try{
    const loaded=await loadTransm(path,taskId,{signal:controller.signal});
    if(!current())return;
    table=loaded;syncNavigation();
    if(table.state==='ready'){
      if(open||currentModule==='transm')enterTransm();
      else if(announce)topStatus('✓ 已有翻译表 · '+table.rows.length+' 条 · 可直接加载','ok');
    }else{
      frame.setTransmRows(null);
      if(currentModule==='transm'){currentModule='settings';$('workspace').hidden=true;$('settings-workspace').hidden=false;settings?.activate();}
      if(announce)topStatus('尚无翻译表 · 点击 transm 组导入校译结果','warning');
    }
  }catch(error){
    if(!current())return;
    table=null;frame.setTransmRows(null);
    if(currentModule==='transm'){currentModule='settings';$('workspace').hidden=true;$('settings-workspace').hidden=false;settings?.activate();}
    syncNavigation();topStatus('翻译表加载失败：'+error.message+' · 请核验待译工作台前置任务','error');
  }finally{if(tableRequest===controller)tableRequest=null;}
}
async function verifyWorkspaceIO(selected,{afterSave=false,uncommitted=false,autoOpen=false}={}){
  const generation=++probeGeneration;selectedPath=selected;verifiedPath='';clearTable();syncNavigation();
  if(!selected){
    topStatus(afterSave?'✓ 全局设置已保存 · 尚未绑定工作目录':'尚未绑定工作区资料目录','warning');return;
  }
  topStatus((afterSave?'✓ 全局设置已保存 · ':'')+'正在验证工作区文件读写…');
  try{
    await frameWorkspaceIO.probe(selected);
    if(generation!==probeGeneration)return;
    verifiedPath=selected;syncNavigation();
    await refreshTransm(selected,null,{open:autoOpen});
  }catch(error){
    if(generation!==probeGeneration)return;
    verifiedPath='';clearTable();syncNavigation();
    topStatus((afterSave?'全局设置已保存，但':'')+'工作区文件读写验证失败：'+error.message,'error');
  }
}
// The chooser reports every explicit adoption, including an unchanged path.
// Changed paths already trigger the Settings-owned `settings.changed` port.
// Re-adopting the same path must still verify filesystem access, not just
// replay the generic warning from the directory widget.
document.addEventListener('workspace-directory-adopted',event=>{
  const {key,path,unchanged}=event.detail||{};
  if(currentModule!=='settings'||key!=='workspace.dataDirectory')return;
  event.preventDefault();
  if(unchanged)void verifyWorkspaceIO(path,{uncommitted:settings?.hasUnsaved()||false});
  else topStatus('正在验证工作区文件读写…');
  // Settings may emit its generic unsaved/loaded message AFTER the change
  // listener starts the probe. Reassert the progress state after the chooser
  // finishes, without starting a second filesystem request.
});
function refreshSettingsHistory(){
  const root=$('settings-workspace');
  const history=settings?.history||{undo:0,redo:0};
  const undo=root.querySelector('#settings-undo');
  const redo=root.querySelector('#settings-redo');
  if(undo)undo.disabled=!history.undo;
  if(redo)redo.disabled=!history.redo;
}
function settingsStatus(message,kind){
  topStatus(message,kind);
  queueMicrotask(refreshSettingsHistory);
}

async function getSettings(){
  if(settings)return settings;
  if(!loadingSettings)loadingSettings=(async()=>{
    // The publisher, not the browser, is the authority for the local directory
    // serving the current /labs/<name>/ entry. A dev build has no such directory.
    const expectedName=new URL('.',location.href).pathname.split('/').filter(Boolean).at(-1);
    try{
      const response=await fetch(new URL('release-version.json',location.href),{cache:'no-store'});
      if(!response.ok)throw Error('HTTP '+response.status);
      const metadata=await response.json();
      if(metadata?.name===expectedName&&typeof metadata.publishDirectory==='string'&&
        metadata.publishDirectory.startsWith('/')&&!/[\r\n\0]/.test(metadata.publishDirectory))
        publishedDirectory=metadata.publishDirectory;
    }catch{publishedDirectory='';}
    const {createSettingsModule}=await import('../settings-module.js');
    const module=createSettingsModule($('settings-workspace'),settingsStatus,frameDirectoryPort,io);
    module.register({module:'F',key:'globalUi.font.family',category:['全局 UI','字体'],
      label:'字体 Sarasa（只读）',comment:'Sarasa Fixed SC；字体家族固定',
      type:'string',control:'readonly',defaultValue:'Sarasa',message:'settings.changed'});
    module.register({module:'F',key:'globalUi.font.size',category:['全局 UI','字体'],
      label:'字号',comment:'整个 Lab Frame 的字号，8–32 px',
      type:'number',control:'slider',defaultValue:16,min:8,max:32,step:1,
      unit:'px',message:'settings.changed'});
    module.register({module:'F',key:'runtime.workDirectory',category:['运行环境','目录'],
      label:'工作目录',comment:'当前发布入口对应的本机目录；只读，与业务模块无关',
      type:'string',control:'readonly',defaultValue:publishedDirectory||'未发布',
      message:'settings.changed'});
    module.register({module:'F',key:'workspace.dataDirectory',category:['工作区','目录'],
      label:'资料目录',comment:'通用资料目录绑定；不检查 OCR、MinerU 或 PDF',
      type:'path',control:'directory-tree',defaultValue:'',message:'settings.changed'});
    module.subscribe({module:'F',key:'globalUi.font.size'},({value})=>setSize(value));
    // A directory-picker adoption (or a valid CM6 settings.json edit) is
    // already a runtime change. Probe it immediately, BEFORE explicit Save,
    // without storing it or changing Main's Settings document. Do not probe
    // during initial load; the startup module switch verifies the saved path.
    module.subscribe({module:'F',key:'workspace.dataDirectory'},({value,origin})=>{
      if(origin==='cm6')void verifyWorkspaceIO(value,{uncommitted:true});
    });
    await module.load();settings=module;mountSettingsNavigation();refreshSettingsHistory();return module;
  })().catch(error=>{loadingSettings=null;throw error;});
  return loadingSettings;
}
function mountSettingsNavigation(){
  const source=$('settings-workspace').querySelector('.ocr-settings-source');
  if(!source||source.querySelector('.ocr-source-file-toolbar'))return;
  const bar=document.createElement('div');bar.className='ocr-source-file-toolbar';
  // Navigation has one settings.json entry; no back button or second menu.
  const select=document.createElement('select');select.className='ocr-source-file-select';
  select.setAttribute('aria-label','源码文件导航');
  // Clone only the underlying authoritative select/optgroup, never Tom's DOM.
  select.append(...[...frameFileSelect.children].map(child=>child.cloneNode(true)));
  select.value='settings';
  select.addEventListener('change',()=>{if(['settings','transm'].includes(select.value))void showModule(select.value);});
  const actions=document.createElement('div');actions.className='ocr-source-undo-redo';
  actions.setAttribute('role','group');actions.setAttribute('aria-label','源码撤销与重做');
  for(const [name,action,label] of [['undo',()=>settings?.undo(),'撤销'],
    ['redo',()=>settings?.redo(),'重做']]){
    const button=document.createElement('button');button.type='button';
    button.id='settings-'+name;button.textContent=name==='undo'?'↶':'↷';
    button.setAttribute('aria-label',label);button.title=label;button.disabled=true;
    button.addEventListener('click',()=>{action();queueMicrotask(refreshSettingsHistory);});
    actions.append(button);
  }
  bar.append(select,actions);source.prepend(bar);
  enhanceNavigationSelect(select,{search:true,kind:'files'});
  wireTransm(select);syncNavigation();refreshSettingsHistory();
}
async function showModule(name){
  if(name==='transm'){
    if(table?.state==='ready')return refreshTransm(verifiedPath,table.taskId,{open:true});
    return;
  }
  currentModule='settings';$('workspace').hidden=true;$('settings-workspace').hidden=false;$('global-save').disabled=false;
  ++probeGeneration;topStatus('正在打开全局设置…');
  try{
    const module=await getSettings();
    if(currentModule==='settings'){
      module.activate();
      topStatus('全局设置已就绪 · 字体 Sarasa · 字号 '+module.get('globalUi.font.size')+' px');
      const autoOpen=startup;startup=false;
      void verifyWorkspaceIO(module.get('workspace.dataDirectory'),{autoOpen});
    }
  }catch(error){topStatus('全局设置加载失败：'+error.message,'error');}
}
$('global-save').addEventListener('click',async()=>{
  if(!settings){topStatus('当前无文档可保存；请打开 settings.json 修改设置');return;}
  if(!settings.hasUnsaved()){topStatus('当前没有待保存的全局设置');return;}
  try{const saved=await settings.save();
    if(saved)void verifyWorkspaceIO(settings.get('workspace.dataDirectory'),{afterSave:true});
    else topStatus('● 保存期间设置有新修改','warning');}
  catch(error){topStatus('保存失败：'+error.message,'error');}
});
// Navigation lives inside each AG pane; the brand is a normal /labs/ link.
// No engineering dialog or dirty-state confirmation intercepts navigation.
startFrameAutoUpdate({version:build,report:topStatus});
showModule('settings');
// Reuse Main Settings / CM6 with frame-local IO. No beforeunload/dirty gate,
// SQL, media or source-document writer. No implicit per-slider save.
