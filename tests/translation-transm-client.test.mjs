import test from 'node:test';
import assert from 'node:assert/strict';
import {requestTransm} from '../ui/translation/transm-client.js';
const taskId='a'.repeat(64),plan='b'.repeat(64),context={path:'/book',taskId};
const report=(state='preview')=>({schema:'ocr2md-transm/v1',state,mode:'incremental',task_id:taskId,plan_sha256:plan,files:[],inserted:1,updated:0,skipped:0,changed_fingerprint:0,rejected_files:0});
test('WP06A fixed request parameters and plan-bound receipt',async()=>{
 const requests=[];
 const fetcher=async(url,o)=>{requests.push([url,o.method,o.credentials,JSON.parse(o.body)]);return {ok:true,json:async()=>report(url.endsWith('/import')?'imported':'preview')};};
 await requestTransm('preview',context,'incremental',undefined,undefined,{fetcher});
 await requestTransm('import',context,'incremental',undefined,plan,{fetcher});
 assert.deepEqual(requests,[
 ['/labs/lab-translation/api/transm/preview','POST','same-origin',{workspace:'/book',mode:'incremental'}],
 ['/labs/lab-translation/api/transm/import','POST','same-origin',{workspace:'/book',mode:'incremental',plan_sha256:plan}]]);
});
test('wrong task or plan, HTTP failure, abort and missing plan rejected',async()=>{
 const fetcher=value=>async()=>({ok:true,json:async()=>value});
 await assert.rejects(requestTransm('preview',context,'incremental',undefined,undefined,{fetcher:fetcher({...report(),task_id:'c'.repeat(64)})}),/回执/);
 await assert.rejects(requestTransm('import',context,'incremental',undefined,plan,{fetcher:fetcher({...report('imported'),plan_sha256:'c'.repeat(64)})}),/回执/);
 await assert.rejects(requestTransm('preview',context,'incremental',undefined,undefined,{fetcher:async()=>({ok:false,status:409,json:async()=>({error:'预检变化'})})}),/预检变化/);
 const controller=new AbortController();controller.abort();
 await assert.rejects(requestTransm('preview',context,'incremental',controller.signal,undefined,{fetcher:fetcher(report())}),/取消/);
 await assert.rejects(requestTransm('import',context,'incremental',undefined,'',{fetcher:()=>{throw Error('unexpected fetch');}}),/参数/);
});
