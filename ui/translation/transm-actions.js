import {previewTransm,importTransm} from './transm-client.js';
import './transm-actions.css';
const make=(tag,text='',className='')=>{
  const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;return node;
};
export function createTransmActions({onStatus=()=>{},isCurrent=()=>true}={}){
  const dialog=make('dialog','','translation-data-actions-dialog');dialog.id='translation-transm-actions-dialog';
  dialog.setAttribute('aria-labelledby','translation-transm-actions-title');
  const title=make('h2','transm · 导入校译结果');title.id='translation-transm-actions-title';
  const directory=make('p','','translation-transm-directory');
  const modes=make('fieldset');modes.append(make('legend','导入方式'));
  const radios={};
  for(const [value,text] of [['incremental','增量导入（默认）'],['full','全量初始化']]){
    const label=make('label'),radio=make('input');radio.type='radio';radio.name='transm-mode';radio.value=value;
    label.append(radio,document.createTextNode(text));modes.append(label);radios[value]=radio;
    radio.addEventListener('change',()=>{if(radio.checked){mode=value;void scan();}});
  }
  const warning=make('p','','translation-sql-actions-warning');
  const info=make('p','','translation-transm-info');info.setAttribute('role','status');info.setAttribute('aria-live','polite');
  const summary=make('p','','translation-transm-summary');
  const list=make('div','','translation-transm-files');
  const buttons=make('div','','translation-sql-actions-buttons');
  const rescan=make('button','重新扫描');rescan.type='button';
  const apply=make('button','增量导入');apply.type='button';
  const close=make('button','取消','translation-sql-action-close');close.type='button';
  buttons.append(rescan,apply,close);dialog.append(title,directory,modes,warning,info,summary,list,buttons);document.body.append(dialog);
  let context=null,mode='incremental',report=null,request=null,writing=false;
  const live=()=>context&&dialog.open&&isCurrent(context);
  function paint(){
    modes.disabled=!context?.taskId||writing;
    rescan.disabled=!context?.taskId||writing;
    apply.textContent=mode==='full'?'全量初始化':'增量导入';
    apply.disabled=!live()||Boolean(request)||!report||report.inserted+report.updated===0;
    close.disabled=writing;close.textContent='取消';
    warning.textContent=mode==='full'?'全量可更新同指纹结果；不删除缺席答卷和旧指纹历史。':'仅导入缺失、原句指纹变化或不完整结果；已有完整同指纹译文跳过。';
  }
  function render(result){
    summary.textContent='新增 '+result.inserted+' · 更新 '+result.updated+' · 跳过 '+result.skipped+' · 指纹变化 '+result.changed_fingerprint+' · 拒绝文件 '+result.rejected_files;
    list.replaceChildren();
    if(!result.files.length){list.append(make('p','没有可扫描的 AI 答卷。'));return;}
    const table=make('table'),head=make('thead'),hr=make('tr');
    for(const caption of ['答卷 / AI_ID','有效句','新增','更新','跳过','指纹变化'])hr.append(make('th',caption));
    head.append(hr);table.append(head);const body=make('tbody');
    for(const file of result.files){
      const row=make('tr');
      if(file.state==='rejected'){
        row.className='translation-transm-rejected';row.append(make('td',file.file));const error=make('td','拒绝：'+file.error);error.colSpan=5;row.append(error);
      }else for(const value of [file.file+' / '+file.AI_ID,file.count,file.inserted,file.updated,file.skipped,file.changed_fingerprint])row.append(make('td',String(value)));
      body.append(row);
    }
    table.append(body);list.append(table);
  }
  function invalidate(){
    const uncertain=writing;request?.abort();request=null;report=null;writing=false;context=null;
    if(dialog.open)dialog.close();
    if(uncertain)onStatus('校译导入响应未确认；原目录可能已提交，请重新扫描核对。','warning');
  }
  async function scan(){
    if(!live()||!context.taskId||writing)return;
    request?.abort();const controller=new AbortController();request=controller;const snapshot=context,selectedMode=mode;
    report=null;summary.textContent='';list.replaceChildren();info.textContent='正在只读扫描 trans 目录…';paint();
    const current=()=>request===controller&&context===snapshot&&mode===selectedMode&&live();
    try{
      const result=await previewTransm(snapshot.path,selectedMode,snapshot.taskId,{signal:controller.signal});
      if(!current())return;
      report=result;render(result);
      info.textContent=result.inserted+result.updated?'预检完成，请确认导入。':'预检完成，没有需要写入的结果。';
    }catch(error){if(current()){info.textContent='扫描失败：'+error.message;onStatus(info.textContent,'error');}}
    finally{if(current()){request=null;paint();}}
  }
  async function confirm(){
    if(!live()||request||!report||report.inserted+report.updated===0)return;
    const snapshot=context,plan=report,selectedMode=mode,controller=new AbortController();
    report=null;request=controller;writing=true;info.textContent='正在导入并核验事务…';paint();
    const current=()=>request===controller&&context===snapshot&&live();
    try{
      const result=await importTransm(snapshot.path,selectedMode,snapshot.taskId,plan.plan_sha256,{signal:controller.signal});
      if(!current())return;
      render(result);info.textContent='导入完成。';onStatus('✓ transm 导入完成 · 新增 '+result.inserted+' · 更新 '+result.updated+' · 跳过 '+result.skipped+' · 拒绝文件 '+result.rejected_files,'ok');
    }catch(error){
      if(current()){info.textContent='导入未确认：'+error.message+'。请重新扫描核对。';onStatus(info.textContent,'error');}
    }finally{if(current()){request=null;writing=false;paint();close.textContent='关闭';}}
  }
  rescan.onclick=()=>void scan();apply.onclick=()=>void confirm();
  close.onclick=()=>{if(!writing)invalidate();};
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(!writing)invalidate();});
  return {open(next){
    invalidate();context=Object.freeze({...next});mode='incremental';radios.incremental.checked=true;radios.full.checked=false;
    directory.textContent='资料目录：'+next.path.replace(/\/+$/,'')+'/trans/';
    summary.textContent='';list.replaceChildren();
    info.textContent=next.taskId?'准备扫描…':'请先初始化并核验当前译句表。';
    dialog.showModal();paint();if(next.taskId)void scan();
  },close:invalidate};
}
