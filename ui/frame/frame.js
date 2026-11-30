/** Translation state composition: Frame settings plus public read-only Sentence snapshot. */
import '../styles.css';
import '../obsidian-everforest.css';
import './frame.css';
import {createFrameWorkspace} from './layout.js';
import {initializeTable,loadTable} from '../translation/preparation.js';
import {wireSQLGroup,createSQLActions,createTransmActions} from '../translation/sql-actions.js';
import {requestTransm,loadTransm} from '../translation/transm-client.js';
import {createReadingDocument} from '../translation/document.js';
import {createTranslationJSON} from '../translation/export-json.js';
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
let probeGeneration=0,verifiedPath='',selectedPath='';
let preparation=null,preparationRequest=null,sqlState='unknown',sqlMessage='',transmTaskId=null;
let startup=true,transmTable=null,transmRequest=null,transmError="";
const sqlActions=createSQLActions(()=>void loadSQL({initialize:true,open:true}),()=>void loadSQL());
function openSQLActions(){if(verifiedPath)sqlActions.open(sqlState,sqlMessage,Boolean(preparationRequest));}
const transmActions=createTransmActions(requestTransm,topStatus,ctx=>void refreshTransm(ctx.path,ctx.taskId));
function openTransmActions(){if(verifiedPath)transmActions.open({path:verifiedPath,taskId:!preparationRequest&&sqlState==='ready'?transmTaskId:null});}
wireSQLGroup(frameFileSelect,openSQLActions,{transm:openTransmActions});
function clearTransm(){transmRequest?.abort();transmRequest=null;transmTable=null;transmError="";}
function clearPreparation(){
  clearTransm();transmActions.close();transmTaskId=null;preparationRequest?.abort();preparationRequest=null;preparation=null;sqlState='unknown';sqlMessage='';sqlActions.close();
  frame.setTranslationRows(null);frame.setReadingDocument(null);frame.setJSONArtifact(null);syncNavigation();
}
function settingsNav(){return $('settings-workspace').querySelector('.ocr-source-file-select');}
function syncNavigation(){
  for(const select of [frameFileSelect,settingsNav()]){
    if(!select)continue;
    select.querySelector('optgroup[label="SQL"]')?.remove();
    select.querySelector('optgroup[label="transm"]')?.remove();
    if(verifiedPath){
      const group=document.createElement('optgroup');group.label='SQL';
      if(preparation&&sqlState==='ready')group.append(new Option('译句表','translation'));
      else{const hint=new Option('尚无可加载表','sql-empty');hint.disabled=true;group.append(hint);}
      const transm=document.createElement('optgroup');transm.label='transm';
      if(transmTable?.state==='ready')transm.append(new Option('翻译表','transm'));
      else{const hint=new Option('导入校译结果（点击组标题）','transm-empty');hint.disabled=true;transm.append(hint);}
      select.prepend(group,transm);
    }
    select.value=select===frameFileSelect?(preparation?(currentModule==='transm'&&transmTable?.state==='ready'?'transm':'translation'):''):'settings';
    select.ocrNavigationSelect?.refresh();
  }
}
async function refreshTransm(path,taskId){
  if(!taskId||path!==verifiedPath||path!==selectedPath||taskId!==transmTaskId)return null;
  transmRequest?.abort();const controller=new AbortController();transmRequest=controller;
  const current=()=>transmRequest===controller&&path===verifiedPath&&path===selectedPath&&taskId===transmTaskId;
  try{
    const table=await loadTransm(path,taskId,{signal:controller.signal});
    if(!current())return null;
    transmTable=table;transmError="";
    if(currentModule==='transm'){
      if(table.state==='ready')frame.setTranslationRows(table.rows,'transm');
      else enterTranslation('translation');
    }
    syncNavigation();return table;
  }catch(error){
    if(current()){
      transmTable=null;transmError=error.message;
      if(currentModule==='transm')enterTranslation('translation');
      syncNavigation();topStatus('翻译表加载失败：'+error.message,'error');
    }
    return null;
  }finally{if(transmRequest===controller)transmRequest=null;}
}
async function loadSQL({initialize=false,open=false,view='translation'}={}){
  const path=verifiedPath;
  if(!path||path!==selectedPath)return;
  if(initialize&&(!['missing','legacy'].includes(sqlState)||preparationRequest))return;
  const wasTransm=currentModule==='transm';clearTransm();transmActions.close();transmTaskId=null;preparationRequest?.abort();sqlActions.close();
  const controller=new AbortController();preparationRequest=controller;
  const current=()=>preparationRequest===controller&&verifiedPath===path&&selectedPath===path;
  topStatus(initialize?'正在初始化译句表及无损回填校验…':'正在只读检查译句表…');
  try{
    const result=await (initialize?initializeTable:loadTable)(path,{signal:controller.signal});
    if(!current())return;
    if(!initialize&&result.state!=='ready'){
      clearPreparation();sqlState=result.state;
      if(['translation','transm'].includes(currentModule)){currentModule='settings';$('workspace').hidden=true;$('settings-workspace').hidden=false;settings?.activate();}
      syncNavigation();
      topStatus(result.state==='legacy'?'旧译句表需要补全字段 · 请打开 SQL 组':'尚无译句表 · 请打开 SQL 组初始化','warning');
      return;
    }
    const model=createReadingDocument(result);
    const input=await createTranslationJSON(result);
    if(!current())return;
    // Existing Settings is the sole authority for user-entered exchange links.
    const exchange=Object.freeze({input:settings.get('translation.driveInput'),directory:settings.get('translation.driveDirectory')});
    const artifact=Object.freeze({...input,exchange});
    preparation=result;transmTaskId=JSON.parse(input.text).task_id;sqlState='ready';sqlMessage='';
    frame.setTranslationRows(result.rows);frame.setReadingDocument(model,path);frame.setJSONArtifact(artifact);
    syncNavigation();
    const table=await refreshTransm(path,transmTaskId);
    if(!current())return;
    if((open&&currentModule==='settings')||['translation','transm'].includes(currentModule))enterTranslation((open?view:wasTransm?'transm':'translation')==='transm'&&table?.state==='ready'?'transm':'translation');
    else topStatus('✓ 已有译句表 · '+result.rows.length+' 句 · 可直接加载','ok');
    if(transmError)topStatus('翻译表加载失败：'+transmError+' · 原译句表仍可使用','error');
  }catch(error){
    if(!current())return;
    clearPreparation();sqlState='error';sqlMessage=error.message;
    currentModule='settings';$('workspace').hidden=true;$('settings-workspace').hidden=false;settings?.activate();
    syncNavigation();topStatus((initialize?'SQL 初始化失败：':'译句表加载失败：')+error.message,'error');
  }finally{
    if(preparationRequest===controller){preparationRequest=null;syncNavigation();}
  }
}
function enterTranslation(view='translation'){
  if(!preparation||sqlState!=='ready')return;
  currentModule=view;frame.setTranslationRows(view==='transm'?transmTable.rows:preparation.rows,view==='transm'?'transm':'original');$('workspace').hidden=false;$('settings-workspace').hidden=true;$('global-save').disabled=false;
  topStatus(view==='transm'?'✓ 翻译表 · '+transmTable.rows.length+' 条 · 当前 '+transmTable.rows.filter(r=>!r.stale).length+' · 旧指纹 '+transmTable.rows.filter(r=>r.stale).length:'✓ 译句表 · '+preparation.rows.length+' 句 · 可翻译 '+preparation.rows.filter(r=>r.translatable).length+' 句','ok');
  syncNavigation();frame.activate();
}
async function verifyWorkspaceIO(selected,{afterSave=false,uncommitted=false,autoOpen=false}={}){
  const generation=++probeGeneration;
  clearTransm();transmActions.close();transmTaskId=null;preparationRequest?.abort();preparationRequest=null;sqlActions.close();
  if(selected!==selectedPath){selectedPath=selected;verifiedPath='';clearPreparation();}
  if(!selected){verifiedPath='';clearPreparation();
    topStatus(afterSave?'✓ 全局设置已保存 · 尚未绑定工作目录':'尚未绑定工作区资料目录','warning');return;
  }
  topStatus((afterSave?'✓ 全局设置已保存 · ':'')+'正在验证工作区文件读写…');
  try{
    await frameWorkspaceIO.probe(selected);
    if(generation!==probeGeneration)return;
    verifiedPath=selected;syncNavigation();
    await loadSQL({open:autoOpen});
  }catch(error){
    if(generation!==probeGeneration)return;
    verifiedPath='';clearPreparation();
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
    module.register({module:'F',key:'translation.driveInput',category:['校译交接','Google Drive'],
      label:'Google Drive 输入文件链接',comment:'当前 sentences.json 的 Drive 文件链接；换任务时由用户更新',
      type:'string',control:'text',defaultValue:'',message:'settings.changed'});
    module.register({module:'F',key:'translation.driveDirectory',category:['校译交接','Google Drive'],
      label:'Google Drive 交付目录链接',comment:'输入文件所在原目录的 Drive 链接；AI 在此写入自己的 AI_ID.json',
      type:'string',control:'text',defaultValue:'',message:'settings.changed'});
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
  select.addEventListener('change',()=>{if(['settings','translation','transm'].includes(select.value))void showModule(select.value);});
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
  wireSQLGroup(select,openSQLActions,{transm:openTransmActions});
  syncNavigation();refreshSettingsHistory();
}
async function showModule(name){
  if(['translation','transm'].includes(name)){if(preparation&&sqlState==='ready')return loadSQL({open:true,view:name});return;}
  currentModule='settings';$('workspace').hidden=true;$('settings-workspace').hidden=false;$('global-save').disabled=false;
  ++probeGeneration;
  topStatus('正在打开全局设置…');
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
  if(currentModule!=='settings'&&frame.isPromptActive()){
    try{frame.savePrompt();}catch(error){topStatus('Prompt 保存失败：'+error.message,'error');}return;
  }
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
