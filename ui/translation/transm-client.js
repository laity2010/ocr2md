/** Only the server may scan or write the current authorized trans directory. */
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const check=(ok,message)=>{if(!ok)throw Error(message);};
export function validateImportReport(value,{mode,taskId,state}){
  check(value?.schema==='ocr2md-transm/v1'&&value.state===state&&value.mode===mode&&digest(value.task_id)&&value.task_id===taskId&&digest(value.plan_sha256)&&typeof value.table_exists==='boolean'&&Array.isArray(value.files),'校译导入响应或任务身份无效');
  const counters=['inserted','updated','skipped','changed_fingerprint'];
  const totals=Object.fromEntries(counters.map(k=>[k,0]));let rejected=0;
  const names=new Set();
  const files=value.files.map(f=>{
    check(typeof f?.file==='string'&&f.file.endsWith('.json')&&!names.has(f.file)&&integer(f.count),'校译文件报告无效');
    names.add(f.file);
    if(f.state==='valid'){
      check(typeof f.AI_ID==='string'&&f.file===f.AI_ID+'.json'&&digest(f.sha256)&&counters.every(k=>integer(f[k]))&&f.count===f.inserted+f.updated+f.skipped&&f.changed_fingerprint<=f.inserted,'校译文件统计无效');
      for(const k of counters)totals[k]+=f[k];
    }else{
      check(f.state==='rejected'&&typeof f.error==='string'&&f.count===0&&(f.sha256===null||digest(f.sha256)),'拒绝文件报告无效');rejected++;
    }
    return Object.freeze({...f});
  });
  check(counters.every(k=>integer(value[k])&&value[k]===totals[k])&&value.rejected_files===rejected,'校译导入汇总不一致');
  return Object.freeze({...value,files:Object.freeze(files)});
}
async function post(operation,workspace,mode,taskId,{fetcher=fetch,signal,plan}={}){
  check(typeof workspace==='string'&&workspace.startsWith('/')&&['full','incremental'].includes(mode)&&digest(taskId),'校译导入上下文无效');
  const body={workspace,mode};
  if(operation==='import'){check(digest(plan),'缺少有效预检摘要');body.plan_sha256=plan;}
  const response=await fetcher('/labs/lab-translation/api/transm/'+operation,{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  const value=await response.json().catch(()=>null);
  if(!response.ok)throw Error(typeof value?.error==='string'?value.error:'HTTP '+response.status);
  if(signal?.aborted)throw Error('校译请求已取消');
  const result=validateImportReport(value,{mode,taskId,state:operation==='import'?'imported':'preview'});
  if(operation==='import')check(result.plan_sha256===plan,'导入回执与预检不一致');
  return result;
}
export const previewTransm=(workspace,mode,taskId,options)=>post('preview',workspace,mode,taskId,options);
export const importTransm=(workspace,mode,taskId,plan,options={})=>post('import',workspace,mode,taskId,{...options,plan});
