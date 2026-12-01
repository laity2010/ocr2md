import {authorityReply} from './transm-mdline-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {requestTransm,loadTransm,saveTransmAdoptions} from '../ui/translation/transm-client.js';
const source_rows=[{source_line:1,sentence_index:0,raw:'Heding',protected:[],translatable:true,type:'table_caption',level:'>'}];
const taskId='a'.repeat(64),plan='b'.repeat(64),context={path:'/book',taskId};
const report=(state='preview')=>({schema:'ocr2md-transm/v1',state,mode:'incremental',task_id:taskId,plan_sha256:plan,files:[],inserted:1,updated:0,skipped:0,changed_fingerprint:0,rejected_files:0,reset_adoptions:0,table_exists:true});
test('WP06A fixed request parameters and plan-bound receipt',async()=>{
 const requests=[];
 const fetcher=async(url,o)=>{requests.push([url,o.method,o.credentials,JSON.parse(o.body)]);return {ok:true,json:async()=>report(url.endsWith('/import')?'imported':'preview')};};
 await requestTransm('preview',context,'incremental',undefined,undefined,{fetcher});
 await requestTransm('import',context,'incremental',undefined,plan,{fetcher});
 assert.deepEqual(requests,[
 ['/labs/lab-transm/api/transm/preview','POST','same-origin',{workspace:'/book',mode:'incremental'}],
 ['/labs/lab-transm/api/transm/import','POST','same-origin',{workspace:'/book',mode:'incremental',plan_sha256:plan}]]);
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

test('read-only existing table, independent AI rows and historical fingerprints',async()=>{
 const r={source_line:1,sentence_index:0,fingerprint:'d'.repeat(64),AI_ID:'gpt',target_language:'zh-CN',corrected:'Heading',translated:'标题',task_id:taskId,result_sha256:'e'.repeat(64)};
 const value=authorityReply({schema:'ocr2md-transm/v1',state:'ready',source_rows,task_id:taskId,rows:[r,{...r,AI_ID:'muse'}],stale_rows:[{...r,fingerprint:'f'.repeat(64)}]});
 const loaded=await loadTransm('/book',taskId,{fetcher:async(url,o)=>{
  assert.equal(url,'/labs/lab-transm/api/transm/load?workspace=%2Fbook');assert.equal(o.method,'GET');assert.equal(o.credentials,'same-origin');assert.equal(o.body,undefined);
  return {ok:true,json:async()=>value};
 }});
 assert.deepEqual(loaded.rows.map(x=>[x.AI_ID,x.stale]),[['gpt',false],['muse',false]]);
 assert.deepEqual(loaded.rows.map(x=>[x.type,x.level]),[['table_caption','>'],['table_caption','>']]);
 assert.equal(loaded.staleRows.length,1);assert(!('type' in loaded.staleRows[0]));
 await assert.rejects(loadTransm('/book',taskId,{fetcher:async()=>({ok:true,json:async()=>({...value,source_rows:source_rows.map(({type,level,...r})=>r)})})}),/属性/);
 await assert.rejects(loadTransm('/book',taskId,{fetcher:async()=>({ok:true,json:async()=>({...value,mdlineSha256:'f'.repeat(64)})})}),/摘要/);
 await assert.rejects(loadTransm('/book',taskId,{fetcher:async()=>({ok:true,json:async()=>({...value,source_rows:[{...source_rows[0],level:'invalid'}]})})}),/属性/);
 assert.equal(loaded.comparison.text,'Heding');assert.equal(loaded.comparison.candidate('gpt',1),'Heading');
 assert(Object.isFrozen(loaded.rows)&&Object.isFrozen(loaded.rows[0]));
 for(const v of [{...value,task_id:'c'.repeat(64)},{...value,rows:[r,r]},{...value,state:'missing'}])
  await assert.rejects(loadTransm('/book',taskId,{fetcher:async()=>({ok:true,json:async()=>v})}));
 const missing=await loadTransm('/book',taskId,{fetcher:async()=>({ok:true,json:async()=>({...value,state:'missing',source_rows:[],rows:[],stale_rows:[]})})});
 assert.equal(missing.state,'missing');assert.equal(missing.taskId,taskId);assert.deepEqual(missing.rows,[]);assert.equal(missing.comparison.text,'');
});

test('discover the authoritative task without preparing or exporting JSON',async()=>{
 const value=authorityReply({schema:'ocr2md-transm/v1',state:'missing',source_rows:[],task_id:taskId,rows:[],stale_rows:[]});
 const fetcher=async()=>({ok:true,json:async()=>value});
 const result=await loadTransm('/book',null,{fetcher});assert.equal(result.state,'missing');assert.equal(result.taskId,taskId);assert.deepEqual(result.rows,[]);
 await assert.rejects(loadTransm('/book',null,{fetcher:async()=>({ok:true,json:async()=>({...value,task_id:'bad'})})}));
});

test('adoption save is explicit and compare-and-swap bound, rejects invalid receipts',async()=>{
 const revision='f'.repeat(64),next='e'.repeat(64);
 const changes=[{source_line:1,sentence_index:0,fingerprint:'d'.repeat(64),field:'adopted_corrected',AI_ID:'gpt'}];
 const receipt={schema:'ocr2md-transm/v1',state:'adopted',task_id:taskId,adoption_revision:next,updated:1};
 const ack=await saveTransmAdoptions('/book',taskId,revision,changes,{fetcher:async(url,o)=>{
  assert.equal(url,'/labs/lab-transm/api/transm/adopt');assert.equal(o.method,'POST');assert.equal(o.credentials,'same-origin');
  assert.deepEqual(JSON.parse(o.body),{workspace:'/book',adoption_revision:revision,changes});
  return {ok:true,json:async()=>receipt};
 }});
 assert.equal(ack.adoption_revision,next);
 await assert.rejects(saveTransmAdoptions('/book',taskId,revision,changes,{fetcher:async()=>({ok:false,status:409,json:async()=>({error:'采用冲突'})})}),/冲突/);
 await assert.rejects(saveTransmAdoptions('/book',taskId,revision,changes,{fetcher:async()=>({ok:true,json:async()=>({...receipt,task_id:next})})}),/回执/);
});

test('full initialization requires an explicit reset count and incremental cannot reset',async()=>{
 const reply={...report(),mode:'full',inserted:0,updated:0,skipped:2,reset_adoptions:1};
 const mock=value=>async()=>({ok:true,json:async()=>value});
 const value=await requestTransm('preview',context,'full',undefined,undefined,{fetcher:mock(reply)});
 assert.equal(value.reset_adoptions,1);
 await assert.rejects(requestTransm('preview',context,'full',undefined,undefined,{fetcher:mock({...reply,reset_adoptions:undefined})}),/回执/);
 await assert.rejects(requestTransm('preview',context,'incremental',undefined,undefined,{fetcher:mock({...reply,mode:'incremental'})}),/回执/);
});
