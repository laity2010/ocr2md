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
   const source_rows=[{source_line:1,sentence_index:0,raw:'# Intro\n',translatable:false,protected:[]},{source_line:2,sentence_index:0,raw:'Heding! abc?\n',translatable:true,protected:[],type:'table_caption',level:'>'},{source_line:3,sentence_index:0,raw:'Second line.\n',translatable:true,protected:[]}];
   const saved=new Map();
   const existing=path=>({rows:[base(path),{...base(path),AI_ID:'muse',corrected:'Heading abc?\n'}],stale_rows:[{...base(path),fingerprint:'f'.repeat(64)}]});
   saved.set('/demo/books/c',{...existing('/demo/books/c'),rows:[base('/demo/books/c'),{...base('/demo/books/c'),AI_ID:'muse',corrected:'Heading abc?\n'},{...base('/demo/books/c'),AI_ID:'gemini',corrected:'Heading ab?\n'}]});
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

   const sql=page.locator('#sql-workspace');
   const sqlOption=scope=>nav(scope).locator('option[value="sql"]');
   const rowLocator=()=>sql.locator('.ag-row[role="row"]');
   const portState=()=>sql.locator('.ocr-outline-grid').evaluate(el=>{
    const p=el.ocrTableBrowserPort;
    return {rows:p.getDisplayedRows(),columns:p.getColumns().map(x=>x.field),filters:p.getFilterModel()};
   });
   assert.equal(await sqlOption(settings).count(),0);
   assert.equal(await sql.locator('.ag-root-wrapper').count(),0);
   await bind('/demo/books/b','尚无翻译表');
   assert.equal(await sqlOption(settings).count(),0);
   assert.equal(requests.length,0);
   await bind('/demo/books/c','已有翻译表');
   await sqlOption(settings).waitFor({state:'attached'});
   await chooseNav(settings,'transm');await waitStatus('✓ 翻译表 · 4 条');
   const doc=()=>workspace.locator('#editor .cm-content').evaluate(el=>el.cmTile.root.view.state.doc.toString());
   const oldDoc=await doc(),before=requests.length,loadCount=loads.length;
   await chooseNav(workspace,'sql');await waitStatus('✓ 浏览 SQL · transm · 3 条');
   await sql.waitFor({state:'visible'});
   assert.equal(await workspace.isVisible(),false);assert.equal(await nav(sql).inputValue(),'sql');
   assert.equal(requests.length,before);assert.equal(loads.length,loadCount+1);
   await page.waitForFunction(()=>document.querySelectorAll('#sql-workspace .ag-row[role="row"]').length===3);
   const state=await portState();
   assert.deepEqual(state.columns,['source_line','sentence_index','type','level','pbs','line_type','title_level','AI_ID','adopted_corrected','adopted_translated','corrected','translated','target_language','fingerprint','task_id','result_sha256','stale']);
   assert.equal(state.rows.filter(x=>x.stale).length,0);
   assert(state.rows.filter(x=>!x.stale).every(x=>x.type==='table_caption'&&x.level==='>'));
   assert(state.rows.every(x=>x.pbs==='p0b2s0'&&x.line_type==='text'&&x.title_level===null));
   const typeHeader=sql.locator('.ag-header-cell[col-id="type"]');
   const typeFilter=typeHeader.locator('.ag-header-cell-filter-button');
   if(name==='iPad-WebKit')await typeFilter.tap();else await typeFilter.click();
   const typePopup=page.locator('.ocr-enum-filter[aria-label="type 筛选"]:visible');
   await typePopup.waitFor();
   await typePopup.locator('[data-filter-value="all"] input').uncheck();
   await typePopup.locator('[data-filter-value="table_caption"] input').check();
   await page.waitForFunction(()=>document.querySelector('#sql-workspace .ocr-outline-grid').ocrTableBrowserPort.getDisplayedRows().length===3);
   assert((await portState()).rows.every(x=>!x.stale));
   await typePopup.locator('[data-filter-value="all"] input').check();
   await page.keyboard.press('Escape');
   await page.waitForFunction(()=>document.querySelector('#sql-workspace .ocr-outline-grid').ocrTableBrowserPort.getDisplayedRows().length===3);
   assert.deepEqual(state.rows.map(x=>x.AI_ID).sort(),['gemini','gpt','muse']);
   const keys=await rowLocator().evaluateAll(nodes=>nodes.map(n=>JSON.parse(n.getAttribute('row-id').replaceAll('&quot;','"'))));
   assert.equal(new Set(keys.map(k=>JSON.stringify(k))).size,3);
   assert.equal(keys.filter(k=>k[2]==='f'.repeat(64)).length,0);
   const ai=sql.locator('.ag-header-cell[col-id="AI_ID"]');
   const filter=ai.locator('.ag-header-cell-filter-button');
   if(name==='iPad-WebKit')await filter.tap();else await filter.click();
   const popup=page.locator('.ocr-enum-filter[aria-label="AI_ID 筛选"]:visible');
   await popup.waitFor();
   const check=v=>popup.locator('[data-filter-value="'+v+'"] input');
   await check('all').uncheck();await check('gpt').check();
   await page.waitForFunction(()=>document.querySelector('#sql-workspace .ocr-outline-grid').ocrTableBrowserPort.getDisplayedRows().length===1);
   assert.deepEqual((await portState()).rows.map(r=>r.AI_ID),['gpt']);
   // AG's native row animations retain outgoing DOM nodes briefly; assert
   // the settled DOM independently from the immediate public row model.
   await page.waitForFunction(()=>{const cells=[...document.querySelectorAll('#sql-workspace .ag-row[role="row"] [col-id="AI_ID"]')];return cells.length===1&&cells.every(x=>x.textContent==='gpt');});
   assert.deepEqual(await rowLocator().locator('[col-id="AI_ID"]').allTextContents(),['gpt']);
   await check('muse').check();await page.waitForFunction(()=>document.querySelector('#sql-workspace .ocr-outline-grid').ocrTableBrowserPort.getDisplayedRows().length===2);
   assert.deepEqual((await portState()).filters,{AI_ID:{values:['gpt','muse']}});
   await check('all').check();await page.waitForFunction(()=>document.querySelector('#sql-workspace .ocr-outline-grid').ocrTableBrowserPort.getDisplayedRows().length===3);
   await page.keyboard.press('Escape');
   await ai.locator('.ag-header-cell-text').click();
   await page.waitForFunction(()=>document.querySelector('#sql-workspace .ocr-outline-grid').ocrTableBrowserPort.getDisplayedRows()[0]?.AI_ID==='gemini');
   assert.deepEqual((await portState()).rows.map(r=>r.AI_ID),['gemini','gpt','muse']);
   await page.locator('#global-save').click();await waitStatus('SQL 浏览为只读');
   assert.equal(requests.length,before);
   await chooseNav(sql,'transm');await waitStatus('✓ 翻译表 · 4 条');
   assert.equal(await sql.isVisible(),false);assert.equal(await sql.locator('.ag-root-wrapper').count(),0);
   assert.equal(await doc(),oldDoc);
   // Existing unsaved choice is protected; opening browser never flushes it.
   failAdopt=true;
   await workspace.getByRole('checkbox',{name:'采用 gpt',exact:true}).check();
   await waitStatus('保存失败');
   const reqBefore=requests.length,loadsBefore=loads.length;
   await chooseNav(workspace,'sql');await waitStatus('请先保存校正采用，再浏览 SQL');
   assert.equal(await workspace.isVisible(),true);assert.equal(await nav(workspace).inputValue(),'transm');
   assert.equal(loads.length,loadsBefore);assert.equal(requests.length,reqBefore);
   failAdopt=false;await page.locator('#global-save').click();await waitStatus('校正采用已保存');
   await chooseNav(workspace,'sql');await waitStatus('✓ 浏览 SQL · transm · 3 条');
   assert.equal((await portState()).rows.filter(r=>r.adopted_corrected===1&&r.AI_ID==='gpt').length,1);
   // Existing SQL group continues to be the single explicit import entrance.
   const importsBefore=requests.filter(r=>r.operation==='import').length;
   await openTransm(sql);await info('没有需要写入');
   await button('取消').click();assert.equal(await sql.isVisible(),true);
   assert.equal(requests.filter(r=>r.operation==='import').length,importsBefore);
   // Same table, different authorized directory; no data or grid leak.
   await chooseNav(sql,'settings');await waitStatus('已有翻译表');
   assert.equal(await sql.locator('.ag-root-wrapper').count(),0);
   saved.set('/demo/books/b',existing('/demo/books/b'));
   await bind('/demo/books/b','已有翻译表');await chooseNav(settings,'sql');
   await waitStatus('✓ 浏览 SQL · transm · 2 条');
   assert.deepEqual((await portState()).rows.map(r=>r.AI_ID).sort(),['gpt','muse']);
   assert((await portState()).rows.every(r=>r.task_id===task('/demo/books/b')));
   await chooseNav(sql,'settings');await waitStatus('已有翻译表');
   denied=true;await bind('/demo/books/d','工作区文件读写验证失败');
   assert.equal(await sqlOption(settings).count(),0);assert.equal(await sql.locator('.ag-root-wrapper').count(),0);
   assert.deepEqual(forbidden,[]);assert.deepEqual(errors,[]);
   console.log(name,'PUBLIC transm browser PASS: real rows/fields/old fingerprint/native filter/sort/read-only/pending protection/saved marks/navigation/directory isolation');
  }finally{await browser.close();}
 }
}finally{server.kill('SIGTERM');}
