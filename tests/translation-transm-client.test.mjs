import test from 'node:test';
import assert from 'node:assert/strict';
import {previewTransm,importTransm,validateImportReport} from '../ui/translation/transm-client.js';
const task='a'.repeat(64),plan='b'.repeat(64),workspace='/book';
const report=(mode='incremental',state='preview')=>({schema:'ocr2md-transm/v1',state,mode,task_id:task,plan_sha256:plan,table_exists:state==='imported',files:[
 {file:'gpt.json',AI_ID:'gpt',state:'valid',sha256:'c'.repeat(64),count:3,inserted:2,updated:0,skipped:1,changed_fingerprint:1},
 {file:'bad.json',state:'rejected',sha256:null,count:0,error:'bad'}],inserted:2,updated:0,skipped:1,changed_fingerprint:1,rejected_files:1});
test('only fixed operation, mode, workspace and plan cross HTTP; reports immutable and task-bound',async()=>{
 const requests=[];
 const fetcher=async(url,options)=>{requests.push([url,options]);return {ok:true,json:async()=>report(JSON.parse(options.body).mode,url.endsWith('/import')?'imported':'preview')};};
 const p=await previewTransm(workspace,'incremental',task,{fetcher});
 assert(Object.isFrozen(p)&&Object.isFrozen(p.files)&&Object.isFrozen(p.files[0]));
 await importTransm(workspace,'incremental',task,p.plan_sha256,{fetcher});
 assert.deepEqual(requests.map(([url,o])=>[url,o.method,o.credentials,JSON.parse(o.body)]),[
 ['/labs/lab-translation/api/transm/preview','POST','same-origin',{workspace,mode:'incremental'}],
 ['/labs/lab-translation/api/transm/import','POST','same-origin',{workspace,mode:'incremental',plan_sha256:plan}]
 ]);
});
test('reject task mismatch, incorrect counts, duplicate files, mode and invalid receipt',async()=>{
 const expect={mode:'incremental',taskId:task,state:'preview'};
 for(const value of [{...report(),task_id:'d'.repeat(64)},{...report(),inserted:3},{...report(),files:[...report().files,report().files[0]]},{...report(),mode:'full'},{...report(),state:'imported'}])
   assert.throws(()=>validateImportReport(value,expect));
 await assert.rejects(importTransm(workspace,'incremental',task,plan,{fetcher:async()=>({ok:true,json:async()=>({...report('incremental','imported'),plan_sha256:'e'.repeat(64)})})}),/回执/);
});
test('HTTP failure, cancellation and missing plan cannot look successful',async()=>{
 await assert.rejects(previewTransm(workspace,'full',task,{fetcher:async()=>({ok:false,status:409,json:async()=>({error:'预检变化'})})}),/预检变化/);
 const c=new AbortController();c.abort();
 await assert.rejects(previewTransm(workspace,'incremental',task,{signal:c.signal,fetcher:async()=>({ok:true,json:async()=>report()})}),/取消/);
 await assert.rejects(importTransm(workspace,'full',task,'',{fetcher:()=>{throw Error('unexpected fetch');}}),/预检摘要/);
});
