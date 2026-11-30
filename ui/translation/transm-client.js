/** WP06A server owns the scan and transaction. Only send its fixed parameters. */
export async function requestTransm(operation,{path,taskId},mode,signal,plan,{fetcher=fetch}={}){
  const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
  if(!['preview','import'].includes(operation)||!['incremental','full'].includes(mode)||!digest(taskId)||!path?.startsWith('/')||operation==='import'&&!digest(plan))throw Error('校译导入参数无效');
  const body={workspace:path,mode};if(operation==='import')body.plan_sha256=plan;
  const response=await fetcher('/labs/lab-translation/api/transm/'+operation,{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  const value=await response.json().catch(()=>null);
  if(!response.ok)throw Error(value?.error||'HTTP '+response.status);
  if(signal?.aborted)throw Error('请求已取消');
  const counts=['inserted','updated','skipped','changed_fingerprint','rejected_files'];
  if(value?.schema!=='ocr2md-transm/v1'||value.state!==(operation==='import'?'imported':'preview')||value.task_id!==taskId||value.mode!==mode||!digest(value.plan_sha256)||operation==='import'&&value.plan_sha256!==plan||!Array.isArray(value.files)||!counts.every(k=>Number.isSafeInteger(value[k])&&value[k]>=0))throw Error('校译导入回执不匹配当前任务');
  return value;
}
