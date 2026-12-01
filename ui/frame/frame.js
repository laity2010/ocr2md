/** Lab-frame composition root: no CMD, SQLite, document, media or settings backend. */
import '../styles.css';
import '../obsidian-everforest.css';
import './frame.css';
import {createFrameWorkspace} from './layout.js';
import {wireSQLGroup,createTransmActions} from '../translation/sql-actions.js';
import {requestTransm,loadTransm,saveTransmAdoptions} from '../translation/transm-client.js';
import {startFrameAutoUpdate} from './refresh.js';
import {createFrameSettingsIO} from './settings-io.js';
import {frameDirectoryPort} from './directory-port.js';
import {frameWorkspaceIO} from './workspace-io.js';
import {createFrameStatus} from './global-status.js';
import {enhanceNavigationSelect} from '../wcp-navigation-select.js';
import {mountSqlGrid} from '../transm/sql-grid.js';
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
let probeGeneration=0,selectedPath='',verifiedPath='',table=null,tablePath='',tableRequest=null;
let startup=true;
const transmActions=createTransmActions(requestTransm,topStatus,(ctx,result)=>void refreshTransm(ctx.path,ctx.taskId,{announce:false,reset:result.mode==='full'}));
function openTransmActions(){
  if(frame.hasPending()){topStatus('● 请先保存校正采用，再导入答卷','warning');return;}
  if(verifiedPath)transmActions.open({path:verifiedPath,taskId:tableRequest?null:table?.taskId??null});
}
function wireTransm(select){wireSQLGroup(select,()=>{},{transm:openTransmActions});}
wireTransm(frameFileSelect);
// Separate full-width AG view. Navigation is the same authoritative select
// adapter as the other modules; create the grid only after a valid GET.
const sqlRoot=$('sql-workspace'),sqlBar=document.createElement('div'),sqlHost=document.createElement('div');
sqlBar.className='ocr-source-file-toolbar';sqlHost.className='ocr-outline-grid';
const sqlSelect=document.createElement('select');sqlSelect.className='ocr-source-file-select';
sqlSelect.setAttribute('aria-label','源码文件导航');
sqlSelect.append(...[...frameFileSelect.children].map(child=>child.cloneNode(true)));
sqlSelect.addEventListener('change',()=>{if(['settings','transm','sql'].includes(sqlSelect.value))void showModule(sqlSelect.value);});
sqlBar.append(sqlSelect);sqlRoot.append(sqlBar,sqlHost);
enhanceNavigationSelect(sqlSelect,{search:true,kind:'files'});wireTransm(sqlSelect);
let sqlGrid=null;
function clearSql(){sqlGrid?.dispose();sqlGrid=null;}
function hideSql(){sqlRoot.hidden=true;clearSql();}
function displaySql(){
  if(currentModule!=='sql'||table?.state!=='ready'||tablePath!==verifiedPath)return;
  $('workspace').hidden=true;$('settings-workspace').hidden=true;sqlRoot.hidden=false;
  if(sqlGrid)sqlGrid.setRows(table.rows);
  else sqlGrid=mountSqlGrid(sqlHost,table.rows);
  topStatus('✓ 浏览 SQL · transm · '+table.rows.length+' 条 · 只读','ok');
  syncNavigation();
}
function syncNavigation(){
  for(const select of [frameFileSelect,$('settings-workspace').querySelector('.ocr-source-file-select'),sqlSelect]){
    if(!select)continue;
    select.querySelector('optgroup[label="transm"]')?.remove();
    if(verifiedPath){
      const group=document.createElement('optgroup');group.label='transm';
      if(table?.state==='ready')group.append(new Option('翻译表','transm'),new Option('浏览 SQL','sql'));
      else{const hint=new Option('导入校译结果（点击组标题）','transm-empty');hint.disabled=true;group.append(hint);}
      select.prepend(group);
    }
    select.value=select===frameFileSelect?(table?.state==='ready'?'transm':''):select===sqlSelect?(table?.state==='ready'?'sql':''):'settings';
    select.ocrNavigationSelect?.refresh();
  }
}
function clearTable(){tableRequest?.abort();tableRequest=null;table=null;tablePath='';transmActions.close();clearSql();frame.setTransmRows(null);}
function enterTransm({reset=false}={}){
  if(table?.state!=='ready')return;
  currentModule='transm';hideSql();$('settings-workspace').hidden=true;$('workspace').hidden=false;const path=verifiedPath,taskId=table.taskId;
  frame.setTransmRows(table.rows,table.comparison,{workspace:path,key:JSON.stringify([path,taskId]),revision:table.adoptionRevision,reset,
    save:(revision,changes)=>saveTransmAdoptions(path,taskId,revision,changes),report:topStatus});
  topStatus('✓ 翻译表 · '+table.rows.length+' 条 · 当前 '+table.rows.filter(r=>!r.stale).length+' · 旧指纹 '+table.rows.filter(r=>r.stale).length,'ok');
  syncNavigation();frame.activate();
}
async function refreshTransm(path,taskId=null,{open=false,announce=true,reset=false}={}){
  if(!path||path!==verifiedPath||path!==selectedPath)return;
  tableRequest?.abort();const controller=new AbortController();tableRequest=controller;
  frame.setLocked(true);
  const current=()=>tableRequest===controller&&path===verifiedPath&&path===selectedPath;
  try{
    if(frame.hasPending()&&!await frame.flush())return;
    if(!current())return;
    const loaded=await loadTransm(path,taskId,{signal:controller.signal});
    if(!current())return;
    table=loaded;tablePath=path;syncNavigation();
    if(table.state==='ready'){
      if(open||currentModule==='transm')enterTransm({reset});
      else if(currentModule==='sql'){if(reset)frame.setTransmRows(null);displaySql();}
      else if(reset)frame.setTransmRows(null);
      else if(announce)topStatus('✓ 已有翻译表 · '+table.rows.length+' 条 · 可直接加载','ok');
    }else{
      frame.setTransmRows(null);
      if(['transm','sql'].includes(currentModule)){currentModule='settings';hideSql();$('workspace').hidden=true;$('settings-workspace').hidden=false;settings?.activate();}
      if(announce)topStatus('尚无翻译表 · 点击 transm 组导入校译结果','warning');
    }
  }catch(error){
    if(!current())return;
    table=null;tablePath='';frame.setTransmRows(null);
    if(['transm','sql'].includes(currentModule)){currentModule='settings';hideSql();$('workspace').hidden=true;$('settings-workspace').hidden=false;settings?.activate();}
    syncNavigation();topStatus('翻译表加载失败：'+error.message+' · 请核验待译工作台前置任务','error');
  }finally{if(tableRequest===controller){tableRequest=null;frame.setLocked(false);}}
}
async function verifyWorkspaceIO(selected,{afterSave=false,uncommitted=false,autoOpen=false}={}){
  const generation=++probeGeneration;
  selectedPath=selected;verifiedPath='';tableRequest?.abort();tableRequest=null;transmActions.close();syncNavigation();
  frame.setLocked(true);
  if(frame.hasPending()&&!await frame.flush()){
    if(generation===probeGeneration){frame.setLocked(false);topStatus('● 旧目录采用尚未确认保存，暂不切换 · 点击全局保存重试','error');}
    return;
  }
  if(generation!==probeGeneration)return;
  if(selected!==tablePath||!selected)clearTable();
  if(!selected){
    frame.setLocked(false);topStatus(afterSave?'✓ 全局设置已保存 · 尚未绑定工作目录':'尚未绑定工作区资料目录','warning');return;
  }
  topStatus((afterSave?'✓ 全局设置已保存 · ':'')+'正在验证工作区文件读写…');
  try{
    await frameWorkspaceIO.probe(selected);
    if(generation!==probeGeneration)return;
    verifiedPath=selected;syncNavigation();
    await refreshTransm(selected,null,{open:autoOpen});
  }catch(error){
    if(generation!==probeGeneration)return;
    verifiedPath='';clearTable();syncNavigation();frame.setLocked(false);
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
  select.addEventListener('change',()=>{if(['settings','transm','sql'].includes(select.value))void showModule(select.value);});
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
  if(name==='sql'){
    if(!verifiedPath||tablePath!==verifiedPath||table?.state!=='ready'){syncNavigation();return;}
    // Browsing is read-only; do not force a pending review save. Its
    // existing idle or explicit Save mechanism is the only write route.
    if(frame.hasPending()){syncNavigation();topStatus('● 请先保存校正采用，再浏览 SQL','warning');return;}
    currentModule='sql';$('workspace').hidden=true;$('settings-workspace').hidden=true;sqlRoot.hidden=false;
    topStatus('正在读取 transm 表…');syncNavigation();
    return refreshTransm(verifiedPath,table.taskId);
  }
  if(name==='transm'){
    if(verifiedPath&&tablePath===verifiedPath&&table?.state==='ready')return refreshTransm(verifiedPath,table.taskId,{open:true});
    return;
  }
  currentModule='settings';hideSql();$('workspace').hidden=true;$('settings-workspace').hidden=false;$('global-save').disabled=false;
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
  if(frame.hasPending()){
    if(!await frame.flush())return;
    if(currentModule!=='settings')return;
    if(!verifiedPath&&!settings?.hasUnsaved()){void verifyWorkspaceIO(settings.get('workspace.dataDirectory'));return;}
    if(!settings?.hasUnsaved())return;
  }
  if(currentModule==='transm'){topStatus('✓ 校正采用与已保存标记一致','ok');return;}
  if(currentModule==='sql'){topStatus('SQL 浏览为只读 · 无需保存','ok');return;}
  if(!settings){topStatus('当前无文档可保存；请打开 settings.json 修改设置');return;}
  if(!settings.hasUnsaved()){topStatus('当前没有待保存的全局设置');return;}
  try{const saved=await settings.save();
    if(saved)void verifyWorkspaceIO(settings.get('workspace.dataDirectory'),{afterSave:true});
    else topStatus('● 保存期间设置有新修改','warning');}
  catch(error){topStatus('保存失败：'+error.message,'error');}
});
// Navigation lives inside each AG pane; the brand is a normal /labs/ link.
// No engineering dialog or dirty-state confirmation intercepts navigation.
window.addEventListener('beforeunload',event=>{
  if(frame.hasPending()){event.preventDefault();event.returnValue='';}
});
startFrameAutoUpdate({version:build,report:topStatus,reload:()=>{
  frame.setLocked(true);
  void frame.flush().then(ok=>{if(ok&&!frame.hasPending())location.reload();else frame.setLocked(false);});
}});
showModule('settings');
// The source document stays read-only. Only adopted_corrected marks are
// saved by the calibration session; Settings retains its own existing history.
