/** V2 SQL group/title and modal interaction, using the existing Tom Select adapter. */
import './sql-actions.css';
export function wireSQLGroup(select,open,extra={}){
  const actions={SQL:open,...extra};
  const tom=select.ocrNavigationSelect.tom;
  const dropdown=tom.dropdown;
  function activate(event){
    const header=event.target.closest('.optgroup-header');
    const label=header?.textContent.trim();
    const action=header?.closest('.optgroup')&&Object.hasOwn(actions,label)&&actions[label];
    if(typeof action!=='function')return;
    event.preventDefault();event.stopPropagation();tom.close();action();
  }
  function decorate(){
    for(const h of dropdown.querySelectorAll('.optgroup-header')){
      const label=h.textContent.trim();if(!Object.hasOwn(actions,label))continue;
      if(h.getAttribute('role')!=='button')h.setAttribute('role','button');
      if(h.tabIndex!==0)h.tabIndex=0;
      h.setAttribute('aria-label',label+' · 数据操作');
    }
  }
  dropdown.addEventListener('click',activate,true);
  dropdown.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key))activate(e);},true);
  tom.wrapper.addEventListener('keydown',e=>{
    if(e.altKey&&e.key==='Enter'&&select.querySelector('optgroup[label="SQL"]')){
      e.preventDefault();e.stopPropagation();tom.close();open();
    }

  },true);
  tom.control_input?.setAttribute('aria-keyshortcuts','Alt+Enter');
  tom.on('dropdown_open',decorate);
  new MutationObserver(decorate).observe(dropdown,{childList:true,subtree:true});
}
function createDataActions(id,title,notice){
  const dialog=document.createElement('dialog');dialog.id=id;
  const titleId=id.replace(/-dialog$/,'-title');
  dialog.setAttribute('aria-labelledby',titleId);
  const heading=document.createElement('h2');heading.id=titleId;heading.textContent=title;
  const info=document.createElement('p');info.className='translation-sql-actions-info';
  const buttons=document.createElement('div');buttons.className='translation-sql-actions-buttons';
  const init=document.createElement('button');init.type='button';init.className='translation-sql-action-import';buttons.append(init);
  const recheck=document.createElement('button');recheck.type='button';recheck.textContent='重新检查';recheck.hidden=true;buttons.append(recheck);
  const warning=document.createElement('p');warning.className='translation-sql-actions-warning';warning.textContent=notice;
  const close=document.createElement('button');close.type='button';close.className='translation-sql-action-close';close.textContent='取消';
  dialog.append(heading,info,buttons,warning,close);document.body.append(dialog);
  return {dialog,info,buttons,init,recheck,warning,close};
}
export function createSQLActions(onInitialize,onRecheck){
  const {dialog,info,init,recheck,close}=createDataActions('translation-sql-actions-dialog','SQL · 数据操作','仅处理本州译句表；不覆盖已有编辑、不修改原句表或原文。');
  recheck.onclick=()=>{dialog.close();onRecheck();};
  close.onclick=()=>dialog.close();init.onclick=()=>{if(!init.disabled){dialog.close();onInitialize();}};
  return {open(state,message,busy){
    init.textContent=state==='legacy'?'补全旧译句表字段':'初始化译句表';
    init.disabled=busy||!['missing','legacy'].includes(state);
    recheck.hidden=state!=='error';recheck.disabled=busy;
    info.textContent=busy?'正在核验译句表…':state==='ready'?'译句表已存在，可直接加载，无需初始化。':state==='missing'?'已验证上游原句，首次创建译句表。':state==='legacy'?'旧表需要显式补全 text 字段；原有数据必须一致。':message||'前置条件未满足，不能初始化。';
    if(!dialog.open)dialog.showModal();
  },close(){if(dialog.open)dialog.close();}};
}


// WP06BR: reuse the SQL group and dialog, only bind the existing transm API.
export function createTransmActions(request,onStatus,onImported=()=>{}){
  const {dialog,info,buttons,init,recheck,warning,close}=createDataActions(
    'translation-transm-actions-dialog','transm · 导入校译结果','');
  const pathLabel=document.createElement('p');info.before(pathLabel);
  const mode=document.createElement('select');mode.setAttribute('aria-label','导入方式');
  mode.append(new Option('增量导入（默认）','incremental'),new Option('全量初始化','full'));buttons.before(mode);
  const report=document.createElement('pre');report.className='translation-transm-report';buttons.before(report);
  recheck.textContent='重新扫描';recheck.hidden=false;
  let context=null,plan=null,controller=null,busy=false,writing=false;
  const canApply=value=>!!value&&(value.inserted+value.updated>0||value.mode==='full'&&value.table_exists);
  function paint(){
    mode.disabled=!context?.taskId||writing;
    recheck.disabled=!context?.taskId||writing;
    init.textContent=mode.value==='full'?'全量初始化':'增量导入';
    init.disabled=busy||!canApply(plan);
    close.disabled=writing;
    warning.textContent=mode.value==='full'?'全量初始化清零当前任务的校正及译文采用标记，重新开始审阅；保留未交付答卷和旧指纹历史。此操作不可撤销。':'增量只导入缺失或指纹变化的结果，已有完整结果跳过。';
  }
  function render(value){
    report.textContent=['新增 '+value.inserted+' · 更新 '+value.updated+' · 跳过 '+value.skipped+' · 指纹变化 '+value.changed_fingerprint+' · 拒绝文件 '+value.rejected_files+' · 重置采用标记 '+value.reset_adoptions,
      ...value.files.map(f=>f.state==='valid'?
        f.file+' / '+f.AI_ID+'：有效句 '+f.count+' · 新增 '+f.inserted+' · 更新 '+f.updated+' · 跳过 '+f.skipped+' · 指纹变化 '+f.changed_fingerprint:
        f.file+'：拒绝 · '+f.error)].join('\n');
  }
  function dismiss(){
    if(writing)onStatus('导入结果未确认，请重新扫描原目录核对。','warning');
    controller?.abort();controller=null;context=null;plan=null;busy=false;writing=false;
    if(dialog.open)dialog.close();
  }
  async function run(importing=false){
    if(!context?.taskId||writing||importing&&(!canApply(plan)||busy))return;
    const previous=plan;controller?.abort();const token=new AbortController();controller=token;
    const currentContext=context,selected=mode.value;
    const current=()=>controller===token&&context===currentContext&&dialog.open;
    plan=null;busy=true;writing=importing;close.textContent='取消';
    info.textContent=importing?'正在导入并核验…':'正在只读扫描 trans 目录…';
    report.textContent='';paint();
    try{
      const result=await request(importing?'import':'preview',currentContext,selected,token.signal,previous?.plan_sha256);
      if(!current())return;
      render(result);
      if(importing){
        info.textContent=selected==='full'?'导入完成。已全量初始化，重置采用标记 '+result.reset_adoptions+' 项。':'导入完成。';close.textContent='关闭';
        onStatus('✓ transm 导入完成 · 新增 '+result.inserted+' · 更新 '+result.updated+' · 跳过 '+result.skipped+' · 拒绝文件 '+result.rejected_files,'ok');
        onImported(currentContext,result);
      }else{plan=result;info.textContent='预检完成'+(canApply(result)?'，请确认导入。':'，没有需要写入的结果。');}
    }catch(error){
      if(current()){
        info.textContent=(importing?'导入未确认，请重新扫描：':'扫描失败：')+error.message;
        onStatus(info.textContent,'error');
      }
    }finally{if(current()){controller=null;busy=false;writing=false;paint();}}
  }
  mode.onchange=()=>void run();recheck.onclick=()=>void run();init.onclick=()=>void run(true);
  close.onclick=()=>{if(!writing)dismiss();};
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(!writing)dismiss();});
  return {open(next){
    dismiss();context=next;mode.value='incremental';close.textContent='取消';
    pathLabel.textContent=next.path.replace(/\/+$/,'')+'/trans/';
    report.textContent='';info.textContent=next.taskId?'准备扫描…':'请先初始化并核验当前译句表。';
    dialog.showModal();paint();if(next.taskId)void run();
  },close:dismiss};
}
