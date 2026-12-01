import {authorityReply} from './transm-mdline-fixture.mjs';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium,webkit} from 'playwright';
import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
const socket=createServer();
await new Promise(r=>socket.listen(0,'127.0.0.1',r));
const port=String(socket.address().port);
await new Promise(r=>socket.close(r));
const HOST='http://127.0.0.1:'+port+'/labs/lab-transm/';
const server=spawn('node',['node_modules/vite/bin/vite.js','preview','--config','labs/lab-transm/vite.config.mjs','--host','127.0.0.1','--port',port,'--strictPort'],{stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',b=>log+=b);server.stderr.on('data',b=>log+=b);
try{
 for(let i=0;i<100;i++){try{if((await fetch(HOST)).ok)break;}catch{}if(i===99)throw Error(log);await sleep(200);}
 for(const [name,engine] of [['Chromium',chromium],['iPad-WebKit',webkit]]){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage({viewport:name==='iPad-WebKit'?{width:774,height:1032}:{width:1180,height:860},hasTouch:true});
   const errors=[],requests=[],probes=[],loads=[],forbidden=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.includes('/api/')&&!p.startsWith('/labs/lab-frame/api/workspace-io/')&&!p.startsWith('/labs/lab-transm/api/transm/'))forbidden.push(p);});
   let denied=false,failImport=true,hold=null,failAdopt=false;
   const task=path=>createHash('sha256').update(path).digest('hex');
   const base=path=>({source_line:2,sentence_index:0,AI_ID:'gpt',corrected:'Heading abc.\n',translated:'标题',target_language:'zh-CN',task_id:task(path),fingerprint:'d'.repeat(64),result_sha256:'e'.repeat(64)});
   const raw='A long original sentence with enough words to wrap and scroll. '.repeat(75).trimEnd()+'\n';
   const source_rows=[{source_line:1,sentence_index:0,raw:"\n",translatable:false,protected:[]},{source_line:2,sentence_index:0,raw,translatable:true,protected:[]},{source_line:3,sentence_index:0,raw:'Short disputed text.\n',translatable:true,protected:[]}];
   const saved=new Map(),path='/demo/books/c';
   const existing=path=>({rows:['gemini','gpt','muse'].flatMap((ai,i)=>[
     {...base(path),AI_ID:ai,corrected:raw.replace('original',['Gemini','GPT','Muse'][i])},
     {...base(path),AI_ID:ai,source_line:3,corrected:'Short '+ai+' text.\n'}
   ]),stale_rows:[]});
   saved.set(path,existing(path));
   await page.route('**/labs/lab-frame/api/workspace-io/session',r=>r.fulfill({json:{authorized:true}}));
   await page.route('**/labs/lab-frame/api/workspace-io/roots',r=>r.fulfill({json:{allowedRoots:['/demo/books']}}));
   await page.route('**/labs/lab-frame/api/workspace-io/browse?*',r=>{const path=new URL(r.request().url()).searchParams.get('path');return r.fulfill({json:{path,children:path==='/demo/books'?['a','b','c','d'].map(name=>({name,path:'/demo/books/'+name})):[]}});});
   await page.route('**/labs/lab-frame/api/workspace-io/probe',r=>{probes.push(r.request().postDataJSON().workspace);return denied?r.fulfill({status:403,json:{error:'denied'}}):r.fulfill({json:{verified:true,readable:true,writable:true}});});
   const revision=path=>createHash('sha256').update(JSON.stringify(saved.get(path)??null)).digest('hex');
   await page.route('**/labs/lab-transm/api/transm/**',async r=>{
     const u=new URL(r.request().url()),operation=u.pathname.split('/').at(-1);
     if(operation==='load'){
       assert.equal(r.request().method(),'GET');const path=u.searchParams.get('workspace');loads.push(path);
       if(path.endsWith('/a'))return r.fulfill({status:409,json:{error:'请先初始化译句表'}});
       const v=saved.get(path),reply=authorityReply({schema:'ocr2md-transm/v1',state:v?'ready':'missing',task_id:task(path),source_rows:v?source_rows:[],rows:v?.rows??[],stale_rows:v?.stale_rows??[],adoption_revision:revision(path)});
       if(hold&&path===hold.path){const h=hold;hold=null;h.started();await h.promise;try{await r.fulfill({json:reply});}catch{}return;}
       return r.fulfill({json:reply});
     }
     assert.equal(r.request().method(),'POST');
     const p=r.request().postDataJSON();requests.push({operation,...p});
     if(operation==='adopt'){
       assert.deepEqual(Object.keys(p).sort(),['adoption_revision','changes','workspace']);
       assert.equal(p.adoption_revision,revision(p.workspace));const stored=saved.get(p.workspace);assert(stored);
       if(failAdopt)return r.fulfill({status:503,json:{error:'模拟保存失败'}});
       for(const c of p.changes){
         assert.deepEqual(Object.keys(c).sort(),['AI_ID','field','fingerprint','sentence_index','source_line']);
         assert.equal(c.field,'adopted_corrected');
         assert(stored.rows.some(row=>row.fingerprint===c.fingerprint&&row.source_line===c.source_line&&row.sentence_index===c.sentence_index));
         for(const row of stored.rows)if(row.source_line===c.source_line&&row.sentence_index===c.sentence_index&&row.fingerprint===c.fingerprint)
           row.adopted_corrected=Number(row.AI_ID===c.AI_ID);
       }
       return r.fulfill({json:{schema:'ocr2md-transm/v1',state:'adopted',task_id:task(p.workspace),adoption_revision:revision(p.workspace),updated:p.changes.length}});
     }
     const present=saved.has(p.workspace),stored=saved.get(p.workspace),plan_sha256=createHash('sha256').update(p.workspace+p.mode+revision(p.workspace)).digest('hex');
     const inserted=present?0:2,updated=0,skipped=present?stored.rows.length:0;
     const reset_adoptions=present&&p.mode==='full'?stored.rows.reduce((n,r)=>n+(r.adopted_corrected??0)+(r.adopted_translated??0),0):0;
     const result={schema:'ocr2md-transm/v1',state:operation==='import'?'imported':'preview',mode:p.mode,task_id:task(p.workspace),plan_sha256,table_exists:present||operation==='import',
       files:[{file:'gpt.json',AI_ID:'gpt',state:'valid',sha256:'c'.repeat(64),count:2,inserted,updated,skipped,changed_fingerprint:0},{file:'bad.json',state:'rejected',sha256:null,count:0,error:'占位符缺失'}],inserted,updated,skipped,changed_fingerprint:0,rejected_files:1,reset_adoptions};
     if(operation==='import'){
       assert.deepEqual(p,{workspace:p.workspace,mode:p.mode,plan_sha256});
       if(failImport){failImport=false;return r.fulfill({status:409,json:{error:'导入预检已变化'}});}
       if(!present)saved.set(p.workspace,existing(p.workspace));
       else if(p.mode==='full')for(const row of stored.rows){if(row.adopted_corrected)row.adopted_corrected=0;if(row.adopted_translated)row.adopted_translated=0;}
     }else assert.deepEqual(p,{workspace:p.workspace,mode:p.mode});
     return r.fulfill({json:result});
   });
   await page.goto(HOST,{waitUntil:'domcontentloaded'});
   const settings=page.locator('#settings-workspace'),workspace=page.locator('#workspace'),modal=page.locator('#translation-transm-actions-dialog');
   const nav=scope=>scope.locator('.ocr-source-file-select');
   const option=scope=>nav(scope).locator('optgroup[label="transm"] option[value="transm"]');
   const waitStatus=text=>page.waitForFunction(text=>document.querySelector('#status')?.textContent.includes(text),text).catch(async e=>{console.log('STATUS_DIAGNOSTIC',text,await page.locator('#status').textContent(),errors);throw e;});
   const info=text=>page.waitForFunction(text=>document.querySelector('#translation-transm-actions-dialog .translation-sql-actions-info')?.textContent.includes(text),text);
   const button=text=>modal.getByRole('button',{name:text,exact:true});
   const chooseNav=async(scope,value)=>{const wrapper=scope.locator('.ocr-navigation-files.ts-wrapper');if(!(await wrapper.evaluate(el=>el.classList.contains('dropdown-active'))))await wrapper.locator('.ts-control').click();await page.locator('.ocr-navigation-popup-files:visible [data-value="'+value+'"]').click();};
   const openTransm=async scope=>{const wrapper=scope.locator('.ocr-navigation-files.ts-wrapper');if(!(await wrapper.evaluate(el=>el.classList.contains('dropdown-active'))))await wrapper.locator('.ts-control').click();const h=page.locator('.ocr-navigation-popup-files:visible .optgroup-header').filter({hasText:/^transm$/});await h.waitFor();if(name==='iPad-WebKit')await h.tap();else await h.click();await modal.waitFor();};
   async function adopt(path){
     await settings.locator('.ag-row',{hasText:'dataDirectory'}).click();await page.getByRole('button',{name:'打开目录树'}).click();
     const root=page.locator('wa-tree-item[data-path="/demo/books"]');await root.waitFor();
     if(!(await root.evaluate(el=>el.expanded)))await root.locator('[part="expand-button"]').first().click();
     const child=page.locator('wa-tree-item[data-path="'+path+'"]');await child.waitFor();await child.locator('[part="item"]').first().click();await page.getByRole('button',{name:'采用选中目录'}).click();
     await page.waitForFunction(path=>document.querySelector('[aria-label="当前资料目录"]')?.value===path,path);
   }
   async function bind(path,status){await adopt(path);await waitStatus(status);assert.equal(probes.at(-1),path);}

   await bind(path,'已有翻译表');await chooseNav(settings,'transm');await waitStatus('✓ 翻译表 · 6 条');
   const scroller=ai=>workspace.locator('[data-ai-pane="'+ai+'"] .cm-scroller');
   const positions=()=>page.evaluate(()=>[...document.querySelectorAll('#workspace [data-ai-pane] .cm-scroller')].map(el=>({id:el.closest('[data-ai-pane]').dataset.aiPane,top:el.scrollTop,max:el.scrollHeight-el.clientHeight})));
   await page.waitForFunction(()=>[...document.querySelectorAll('#workspace [data-ai-pane] .cm-scroller')].length===3&&[...document.querySelectorAll('#workspace [data-ai-pane] .cm-scroller')].every(el=>el.scrollHeight-el.clientHeight>400));
   await sleep(250);
   const before=requests.length,right=await workspace.locator('#editor .cm-scroller').evaluate(el=>el.scrollTop);
   const aligned=async(ai,minimum)=>page.waitForFunction(({ai,minimum})=>{
     const nodes=[...document.querySelectorAll('#workspace [data-ai-pane] .cm-scroller')];
     const leader=nodes.find(el=>el.closest('[data-ai-pane]').dataset.aiPane===ai);
     return leader.scrollTop>=minimum&&nodes.every(el=>Math.abs(el.scrollTop-Math.min(leader.scrollTop,el.scrollHeight-el.clientHeight))<3);
   },{ai,minimum},{timeout:6000}).catch(async e=>{console.log('SCROLL_DIAGNOSTIC',name,ai,await positions(),errors);throw e;});
   await scroller('gpt').hover();await page.mouse.wheel(0,180);await aligned('gpt',50);
   console.log(name,'wheel',await positions());
   for(const [ai,target] of [['gemini',320],['muse',90]]){
     // Simulated touch gesture, real native asynchronous scroll event.
     await scroller(ai).evaluate((el,target)=>{el.dispatchEvent(new Event('touchstart',{bubbles:true}));el.scrollTop=target;},target);
     await aligned(ai,target-3);
     const actual=await positions();assert(Math.abs(actual.find(p=>p.id===ai).top-target)<3);
   }
   const stable=await positions();await sleep(150);assert.deepEqual((await positions()).map(p=>p.top),stable.map(p=>p.top));
   assert.equal(await workspace.locator('#editor .cm-scroller').evaluate(el=>el.scrollTop),right);
   assert.equal(requests.length,before);
   await workspace.locator('#editor .cm-content').evaluate(el=>{const v=el.cmTile.root.view;v.dispatch({selection:{anchor:v.state.doc.line(2).from},scrollIntoView:true});});
   await page.waitForFunction(()=>[...document.querySelectorAll('#workspace [data-ai-pane] .cm-scroller')].every(el=>el.scrollTop<=1&&el.textContent.includes('Short disputed text.')));
   assert.equal(requests.length,before);assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);
   console.log(name,'AI linked scroll PASS');
  }finally{await browser.close();}
 }
}finally{server.kill('SIGTERM');}
