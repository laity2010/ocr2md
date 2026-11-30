/** Real translation Frame browser regression. Default: complete historical suite. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium,webkit} from 'playwright';
import {sampleSnapshot} from './translation-original-fixture.mjs';
import {preparedFixture} from './translation-preparation-fixture.mjs';
import {createTranslationJSON} from '../ui/translation/export-json.js';
import {DEFAULT_PROMPT,createPromptParameters} from '../ui/translation/prompt-document.js';
import {historicalPromptBodies} from './translation-prompt-history-fixture.mjs';
import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {readFileSync} from 'node:fs';
const crossFilterOnly=process.argv.includes('--cross-filter');
const driveOnly=process.argv.includes('--drive-only');
const transmOnly=process.argv.includes('--transm-only');
// Use a private loopback port; a timed-out prior preview must not serve this test.
const socket=createServer();
await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve);});
const port=String(socket.address().port);
await new Promise((resolve,reject)=>socket.close(err=>err?reject(err):resolve()));
const HOST=`http://127.0.0.1:${port}/labs/lab-translation/`;
const expectedRelease=JSON.parse(readFileSync(new URL('../labs/lab-translation/dist/release-version.json',import.meta.url),'utf8'));
const server=spawn('node',['node_modules/vite/bin/vite.js','preview','--config','labs/lab-translation/vite.config.mjs','--host','127.0.0.1','--port',port,'--strictPort'],{stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',b=>log+=b);server.stderr.on('data',b=>log+=b);
try{
 for(let i=0;i<100;i++){
   if(server.exitCode!==null||server.signalCode!==null)throw Error('Vite preview exited: '+log);
   if(log.includes(HOST)){
     const response=await fetch(HOST+'release-version.json');
     if(!response.ok)throw Error('Preview version unavailable: '+response.status);
     assert.deepEqual(await response.json(),expectedRelease,'must test this worktree build');
     break;
   }
   if(i===99)throw Error('Vite preview startup timed out: '+log);
   await sleep(150);
 }
 for(const [name,engine] of [['Chromium',chromium],['iPad-WebKit',webkit]]){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage({viewport:name==='iPad-WebKit'?{width:774,height:1032}:{width:1180,height:860},hasTouch:true});
   const errors=[],reads=[],probes=[],loads=[],prepCalls=[];let failed=false,version=0,preparationFailed=false,denied=false,late=null;const persisted=new Map(),exported=new Map(),exports=[];let exportConflict=false;let browserDownloads=0;page.on('download',()=>browserDownloads++);
   const old=await sampleSnapshot(),fresh=await sampleSnapshot(' refreshed'),withFormula=await sampleSnapshot(' prepared',true,true),longSnapshot=await sampleSnapshot(' scroll',true,true,72);
   const prepared=preparedFixture(withFormula),oldPrepared=preparedFixture(old),freshPrepared=preparedFixture(fresh),longPrepared=preparedFixture(longSnapshot);
   persisted.set('/demo/books/d',longPrepared);
   const transmSaved=new Map(),transmLoads=[];
   await page.route('**/labs/lab-translation/api/transm/load?*',async r=>{
     assert.equal(r.request().method(),'GET');const path=new URL(r.request().url()).searchParams.get('workspace');transmLoads.push(path);
     const task_id=JSON.parse((await createTranslationJSON(persisted.get(path))).text).task_id;
     const saved=transmSaved.get(path);
     return r.fulfill({json:{schema:'ocr2md-transm/v1',state:saved?'ready':'missing',task_id,rows:saved?.rows??[],stale_rows:saved?.stale_rows??[]}});
   });
   page.on('pageerror',e=>errors.push(e.message));
   let fileReads=0;
   const driveInput='https://drive.google.com/file/d/testInput/view?usp=drivesdk',driveParent='https://drive.google.com/drive/folders/testParent';
   await page.route('**/labs/lab-frame/api/workspace-io/read?*',r=>{fileReads++;return r.fulfill({status:404,json:{error:'not needed'}});});
   await page.route('**/labs/lab-frame/api/workspace-io/session',r=>r.fulfill({json:{authorized:true}}));
   await page.route('**/labs/lab-frame/api/workspace-io/roots',r=>r.fulfill({json:{allowedRoots:['/demo/books']}}));
   await page.route('**/labs/lab-frame/api/workspace-io/browse?*',r=>{const path=new URL(r.request().url()).searchParams.get('path');return r.fulfill({json:{path,children:path==='/demo/books'?[{path:'/demo/books/a',name:'a'},{path:'/demo/books/b',name:'b'},{path:'/demo/books/c',name:'c'},{path:'/demo/books/d',name:'d'}]:[]}});});
   await page.route('**/labs/lab-frame/api/workspace-io/probe',r=>{probes.push(r.request().postDataJSON().workspace);return denied?r.fulfill({status:403,json:{error:'denied'}}):r.fulfill({json:{verified:true,readable:true,writable:true}});});
   await page.route('**/labs/lab-sentence/api/**',r=>{assert.equal(r.request().method(),'GET');const u=new URL(r.request().url());assert(u.pathname.endsWith('/sentence/snapshot'));reads.push(u.searchParams.get('workspace'));return failed?r.fulfill({status:409,json:{error:'句表已过期'}}):r.fulfill({json:version===3?longSnapshot:version===2?withFormula:version?fresh:old});});
   await page.route('**/labs/lab-translation/api/translation/load?*',async r=>{
    assert.equal(r.request().method(),'GET');
    const path=new URL(r.request().url()).searchParams.get('workspace');loads.push(path);
    const result=persisted.get(path);
    const reply=failed?{status:409,json:{error:'句表已过期，保留原表'}}:{json:result?{...result,state:'ready'}:{schema:'ocr2md-translation-preparation/v2',state:'missing'}};
    if(late&&path===late.path){const gate=late;gate.started();await gate.promise;try{await r.fulfill(reply);}catch{}return;}
    return r.fulfill(reply);
   });
   await page.route('**/labs/lab-translation/api/translation/export',async r=>{
    assert.equal(r.request().method(),'POST');const {workspace,sha256}=r.request().postDataJSON();
    const artifact=await createTranslationJSON(persisted.get(workspace));const digest=createHash('sha256').update(artifact.text).digest('hex');
    assert.equal(sha256,digest);exports.push({workspace,sha256});
    if(exportConflict)return r.fulfill({status:409,json:{error:'已有不同任务，保留原文件'}});
    const state=exported.has(workspace)?'unchanged':'created';exported.set(workspace,artifact.text);
    return r.fulfill({json:{path:workspace+'/trans/sentences.json',sha256:digest,size:Buffer.byteLength(artifact.text),state}});
   });
   await page.route('**/labs/lab-translation/api/translation/initialize',r=>{
    assert.equal(r.request().method(),'POST');
    const input=r.request().postDataJSON();
    const source=version===3?longSnapshot:version===2?withFormula:version?fresh:old;
    assert.deepEqual(input,{workspace:reads.at(-1),source_document_hash:source.source_document_hash,sentence_sha256:source.sentence_sha256});
    prepCalls.push(input);
    if(preparationFailed)return r.fulfill({status:409,json:{error:'已有译句表不一致，拒绝覆盖'}});
    const result=version===3?longPrepared:version===2?prepared:version?freshPrepared:oldPrepared;
    persisted.set(input.workspace,result);return r.fulfill({json:result});
   });
   // Intercept the actual Clipboard API boundary so the fixture never replaces
   // the user's Mac clipboard; exercise success and rejection on both engines.
   await page.addInitScript(()=>{
     window.__promptClipboard={writes:[],deny:false};
     Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText(text){
       if(window.__promptClipboard.deny)return Promise.reject(new DOMException('测试权限拒绝','NotAllowedError'));
       window.__promptClipboard.writes.push(text);return Promise.resolve();
     }}});
   });
   if(driveOnly)await page.addInitScript(old=>{
     const key='ocr2md.lab-translation.prompt.md.v1';
     if(localStorage.getItem(key)===null)localStorage.setItem(key,old);
   },historicalPromptBodies['14949ba']);
   await page.goto(HOST,{waitUntil:'domcontentloaded'});
   const settings=page.locator('#settings-workspace'),workspace=page.locator('#workspace'),grid=workspace.locator('.ocr-outline-grid');
   const nav=scope=>scope.locator('.ocr-source-file-select');
   const chooseNav=async(scope,value)=>{const wrapper=scope.locator('.ocr-navigation-files.ts-wrapper');if(!(await wrapper.evaluate(el=>el.classList.contains('dropdown-active'))))await wrapper.locator('.ts-control').click();else console.log('SQL_NAV_RESTORED_FOCUS',name);await page.locator('.ocr-navigation-popup-files:visible [data-value="'+value+'"]').click();};
   const tableOption=scope=>nav(scope).locator('option[value="translation"]');
   const count=n=>page.waitForFunction(n=>document.querySelectorAll('#workspace .ocr-outline-grid .ag-row').length===n,n,{timeout:10000});
   await settings.locator('.ag-row').first().waitFor();
   assert.equal(await nav(settings).locator('optgroup[label="SQL"]').count(),0);assert.equal(reads.length,0);
   const dialog=page.locator('#translation-sql-actions-dialog');
   const openSQL=async(scope,keyboard=false)=>{const wrapper=scope.locator('.ocr-navigation-files.ts-wrapper');if(!(await wrapper.evaluate(el=>el.classList.contains('dropdown-active'))))await wrapper.locator('.ts-control').click();else console.log('SQL_NAV_RESTORED_FOCUS',name);const h=page.locator('.ocr-navigation-popup-files:visible .optgroup-header').filter({hasText:/^SQL$/});await h.waitFor();if(keyboard)await page.keyboard.press('Alt+Enter');else if(name==='iPad-WebKit')await h.tap();else await h.click();await dialog.waitFor();};
   const init=async()=>{await openSQL(settings);await dialog.getByRole('button',{name:'初始化译句表',exact:true}).click();};
   const waitStatus=text=>page.waitForFunction(text=>document.querySelector('#status')?.textContent.includes(text),text);
   async function adopt(path){
    await settings.locator('.ag-row',{hasText:'dataDirectory'}).click();await page.getByRole('button',{name:'打开目录树'}).click();
    const root=page.locator('wa-tree-item[data-path="/demo/books"]');await root.waitFor();
    if(!(await root.evaluate(el=>el.expanded)))await root.locator('[part="expand-button"]').first().click();
    const child=page.locator('wa-tree-item[data-path="'+path+'"]');await child.waitFor();await child.locator('[part="item"]').first().click();await page.getByRole('button',{name:'采用选中目录'}).click();
    await page.waitForFunction(path=>document.querySelector('[aria-label="当前资料目录"]')?.value===path,path);
   }
   async function bind(path,status='尚无译句表'){await adopt(path);await waitStatus(status);assert.equal(probes.at(-1),path);}
   async function verifyDriveSettings(){
     const prompt=workspace.locator('.translation-prompt-editor');
     const copyButton=workspace.getByRole('button',{name:'复制 Prompt 到剪贴板',exact:true});
     const settingRow=key=>settings.locator('.ag-row [col-id="keyName"]').filter({hasText:new RegExp('^'+key+'$')});
     const inputControl=settings.getByLabel('Google Drive 输入文件链接',{exact:true});
     const directoryControl=settings.getByLabel('Google Drive 交付目录链接',{exact:true});
     const copy=async()=>{
       await workspace.locator('.ocr-preview-mode').selectOption('prompt');
       await copyButton.click();await waitStatus('完整 Prompt 已复制到剪贴板');
       return page.evaluate(()=>window.__promptClipboard.writes.at(-1));
     };
     const toSettings=async()=>{await chooseNav(workspace,'settings');await waitStatus('已有译句表');};
     const toTable=async()=>{await chooseNav(settings,'translation');await workspace.waitFor({state:'visible'});};
     const enter=async(key,control,value)=>{await settingRow(key).click();await control.fill(value);await control.press('Tab');};
     await toSettings();
     assert.equal(await settingRow('handoffMode').count(),0);
     assert.equal(await settings.getByLabel('任务交接方式',{exact:true}).count(),0);
     assert.equal(await settingRow('driveInput').count(),1);assert.equal(await settingRow('driveDirectory').count(),1);
     await toTable();const blocked=await copy();
     if(driveOnly){
       assert(blocked.startsWith(DEFAULT_PROMPT));
       assert.equal(await page.evaluate(()=>localStorage.getItem('ocr2md.lab-translation.prompt.md.v1')),historicalPromptBodies['14949ba']);
     }
     assert(blocked.includes('不可执行'));assert(blocked.includes('input_json: ""'));assert(blocked.includes('output_directory: ""'));assert(blocked.includes('result_filename: "AI_ID.json"'));assert(!blocked.includes('result_json:'));
     await toSettings();
     await enter('driveInput',inputControl,driveInput);
     if(driveOnly){
       await toTable();const partial=await copy();
       assert(partial.includes('input_json: '+JSON.stringify(driveInput)));assert(partial.includes('output_directory: ""'));assert(partial.includes('不可执行'));
       await toSettings();
     }
     await enter('driveDirectory',directoryControl,driveParent);
     await settings.locator('#settings-undo').click();assert.equal(await directoryControl.inputValue(),'');
     await settings.locator('#settings-redo').click();assert.equal(await directoryControl.inputValue(),driveParent);
     const beforeSave=JSON.parse(await page.evaluate(()=>localStorage.getItem('ocr2md.lab-translation.settings.json.v1')));
     assert.notEqual(beforeSave.settings['translation.driveDirectory']?.value,driveParent);
     await page.locator('#global-save').click();
     await page.waitForFunction(({input,dir})=>{const s=JSON.parse(localStorage.getItem('ocr2md.lab-translation.settings.json.v1')).settings;return s['workspace.dataDirectory'].value==='/demo/books/d'&&!Object.hasOwn(s,'translation.handoffMode')&&s['translation.driveInput'].value===input&&s['translation.driveDirectory'].value===dir;},{input:driveInput,dir:driveParent});
     await waitStatus('已有译句表');await page.reload({waitUntil:'domcontentloaded'});await workspace.waitFor({state:'visible'});
     assert.equal(loads.at(-1),'/demo/books/d');
     const driveCopy=await copy();
     assert(driveCopy.includes(driveInput));assert(driveCopy.includes(driveParent));assert(driveCopy.includes('result_filename: "AI_ID.json"'));assert(driveCopy.includes('尚未核验 Drive 文件内容'));assert(!driveCopy.includes('/demo/books/d/trans/sentences.json'));
     await toSettings();await bind('/demo/books/b','已有译句表');await toTable();
     const newTaskCopy=await copy();
     assert(newTaskCopy.includes(driveInput));assert(newTaskCopy.includes(JSON.parse((await createTranslationJSON(persisted.get('/demo/books/b'))).text).task_id));assert(!newTaskCopy.includes(JSON.parse((await createTranslationJSON(longPrepared)).text).task_id));
     await toSettings();await enter('driveDirectory',directoryControl,'');await toTable();
     const noFallback=await copy();
     assert(noFallback.includes('不可执行'));assert(noFallback.includes('input_json: '+JSON.stringify(driveInput)));assert(noFallback.includes('output_directory: ""'));assert(noFallback.includes('result_filename: "AI_ID.json"'));assert(!noFallback.includes('result_json:'));assert(!noFallback.includes('/demo/books/b/trans/'));
     assert.equal(fileReads,0,'no auxiliary workspace file reads');
     assert.deepEqual(errors,[]);
     console.log('TRANSLATION_DRIVE_ONLY_BROWSER_PASS',name,'two settings, no mode, undo/redo, explicit save/reload, current task, missing link blocks, no local fallback');
   }
   if(transmOnly){
     const modal=page.locator('#translation-transm-actions-dialog');
     const requests=[];let failImport=true,complete=false,hold=null;
     await page.route('**/labs/lab-translation/api/transm/**',async r=>{
       const operation=new URL(r.request().url()).pathname.split('/').at(-1);
       if(operation==='load')return r.fallback();
       assert.equal(r.request().method(),'POST');
       const p=r.request().postDataJSON();requests.push({operation,...p});
       const task_id=JSON.parse((await createTranslationJSON(persisted.get(p.workspace))).text).task_id;
       const plan_sha256=createHash('sha256').update(p.workspace+p.mode+String(complete)).digest('hex');
       const inserted=complete?0:1,updated=p.mode==='full'&&!complete?1:0,skipped=2-inserted-updated;
       const report={schema:'ocr2md-transm/v1',state:operation==='import'?'imported':'preview',mode:p.mode,task_id,plan_sha256,
         table_exists:complete||operation==='import',files:[{file:'gpt.json',AI_ID:'gpt',state:'valid',sha256:'c'.repeat(64),count:2,inserted,updated,skipped,changed_fingerprint:inserted},{file:'bad.json',state:'rejected',sha256:null,count:0,error:'占位符缺失'}],
         inserted,updated,skipped,changed_fingerprint:inserted,rejected_files:1};
       if(operation==='import'){
         assert.deepEqual(p,{workspace:p.workspace,mode:p.mode,plan_sha256});
         if(failImport){failImport=false;return r.fulfill({status:409,json:{error:'导入预检已变化'}});}
         complete=true;
         const source=persisted.get(p.workspace).rows.find(r=>r.translatable);
         const base={source_line:source.source_line,sentence_index:source.sentence_index,corrected:source.text,translated:source.text,AI_ID:'gpt',fingerprint:'d'.repeat(64),target_language:'zh-CN',task_id,result_sha256:'e'.repeat(64)};
         transmSaved.set(p.workspace,{rows:[base,{...base,AI_ID:'muse'}],stale_rows:[{...base,fingerprint:'f'.repeat(64)}]});
       }else{
         assert.deepEqual(p,{workspace:p.workspace,mode:p.mode});
         if(hold){const pending=hold;hold=null;pending.started();await pending.promise;try{await r.fulfill({json:report});}catch{}return;}
       }
       return r.fulfill({json:report});
     });
     // Same activation as existing openSQL, no new keyboard protocol.
     const openTransm=async(scope)=>{
       const wrapper=scope.locator('.ocr-navigation-files.ts-wrapper');
       if(!(await wrapper.evaluate(el=>el.classList.contains('dropdown-active'))))await wrapper.locator('.ts-control').click();
       const header=page.locator('.ocr-navigation-popup-files:visible .optgroup-header').filter({hasText:/^transm$/});
       await header.waitFor();
       if(name==='iPad-WebKit')await header.tap();else await header.click();
       await modal.waitFor();
     };
     const mode=modal.getByLabel('导入方式'),report=modal.locator('.translation-transm-report');
     const info=text=>page.waitForFunction(text=>document.querySelector('#translation-transm-actions-dialog .translation-sql-actions-info')?.textContent.includes(text),text);
     const cancel=()=>modal.getByRole('button',{name:'取消',exact:true}).click();
     const button=label=>modal.getByRole('button',{name:label,exact:true});
     assert.equal(await nav(settings).locator('optgroup[label="transm"]').count(),0);
     await bind('/demo/books/a');await openTransm(settings);await info('请先初始化');
     assert.equal(await button('增量导入').isDisabled(),true);assert.equal(requests.length,0);await cancel();
     await openSQL(settings,true);await dialog.getByRole('button',{name:'取消'}).click();
     persisted.set('/demo/books/b',prepared);
     await bind('/demo/books/b','已有译句表');await openTransm(settings);await info('预检完成');
     assert.equal(await mode.inputValue(),'incremental');assert.match(await report.textContent(),/新增 1.*拒绝文件 1/);
     assert.match(await report.textContent(),/bad.json.*占位符缺失/);
     await cancel();assert.equal(requests.filter(r=>r.operation==='import').length,0);
     await chooseNav(settings,'translation');await workspace.waitFor({state:'visible'});
     await openTransm(workspace);await info('预检完成');
     await mode.selectOption('full');await info('预检完成');
     assert.equal(requests.at(-1).mode,'full');assert.match(await report.textContent(),/更新 1/);
     await button('全量初始化').click();await info('导入未确认');assert.equal(await button('全量初始化').isDisabled(),true);
     await button('重新扫描').click();await info('预检完成');await button('全量初始化').click();await info('导入完成');
     await waitStatus('transm 导入完成');await button('关闭').click();
     assert.equal(await nav(workspace).inputValue(),'translation');
     const transmOption=scope=>nav(scope).locator('optgroup[label="transm"] option[value="transm"]');
     await transmOption(workspace).waitFor({state:'attached'});
     const beforeRead=transmLoads.length;
     await chooseNav(workspace,'transm');await waitStatus('翻译表 · 3 条');
     assert.equal(await nav(workspace).inputValue(),'transm');assert(transmLoads.length>beforeRead);
     assert.equal(await workspace.locator('.ocr-ag-module-select').inputValue(),'transm');
     const rowIDs=()=>grid.locator('.ag-row[row-id]').evaluateAll(nodes=>[...new Set(nodes.map(n=>n.getAttribute('row-id')))]);
     await page.waitForFunction(()=>new Set([...document.querySelectorAll('#workspace .ag-row[row-id]')].map(n=>n.getAttribute('row-id'))).size===3);
     assert.equal((await rowIDs()).length,3);
     // AG virtualises horizontally; wait for the actual column, as in the existing Type filter test.
     const aiCells=grid.locator('.ag-cell[col-id="AI_ID"]');
     await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>el.scrollLeft=72);
     await aiCells.first().waitFor({state:'visible'});
     await page.waitForFunction(()=>document.querySelectorAll('#workspace .ag-cell[col-id="AI_ID"]').length===3);
     assert.deepEqual((await aiCells.allTextContents()).sort(),['gpt','gpt','muse']);
     assert.equal(await workspace.locator('#editor .cm-line').first().textContent(),'# Heading');
     await aiCells.filter({hasText:'muse'}).click();
     await page.waitForFunction(()=>document.querySelector('#workspace .ag-row-selected [col-id="AI_ID"]')?.textContent==='muse');
     await chooseNav(workspace,'translation');await waitStatus('译句表 ·');
     assert.equal(await workspace.locator('.ocr-ag-module-select').inputValue(),'original');
     await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>el.scrollLeft=0);
     await grid.locator('.ag-header-cell[col-id="raw"]').waitFor();
     await chooseNav(workspace,'settings');await waitStatus('已有译句表');
     await page.locator('#global-save').click();await waitStatus('已有译句表');
     await page.reload({waitUntil:'domcontentloaded'});await workspace.waitFor({state:'visible'});
     await transmOption(workspace).waitFor({state:'attached'});
     await chooseNav(workspace,'transm');await waitStatus('翻译表 · 3 条');
     // Status updates synchronously; AG removes animated old rows asynchronously.
     await page.waitForFunction(()=>new Set([...document.querySelectorAll('#workspace .ag-row[row-id]')].map(n=>n.getAttribute('row-id'))).size===3);
     assert.equal((await rowIDs()).length,3);
     await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>el.scrollLeft=72);
     await page.waitForFunction(()=>document.querySelectorAll('#workspace .ag-cell[col-id="AI_ID"]').length===3);
     assert.deepEqual((await aiCells.allTextContents()).sort(),['gpt','gpt','muse']);
     await chooseNav(workspace,'settings');await waitStatus('已有译句表');
     let release,started;const promise=new Promise(r=>release=r);const startedPromise=new Promise(r=>started=r);hold={promise,started};
     await openTransm(settings);await startedPromise;await cancel();
     await bind('/demo/books/d','已有译句表');assert.equal(await transmOption(settings).count(),0);await openTransm(settings);await info('预检完成');
     assert.match(await modal.textContent(),/books\/d\/trans\//);assert.equal(requests.at(-1).workspace,'/demo/books/d');release();
     assert.equal(await button('增量导入').isDisabled(),true);await cancel();
     denied=true;await bind('/demo/books/c','工作区文件读写验证失败');assert.equal(await nav(settings).locator('optgroup[label="transm"]').count(),0);
     assert.equal(requests.filter(r=>r.operation==='import').length,2);assert.equal(fileReads,0);assert.deepEqual(errors,[]);
     console.log('TRANSLATION_TRANSM_BROWSER_PASS',name,'shared SQL group/dialog, preview, confirmation, persisted table, AG and reload, cancel, permission, directory isolation');continue;
   }
   if(driveOnly){
     persisted.set('/demo/books/b',prepared);
     await bind('/demo/books/d','已有译句表');await chooseNav(settings,'translation');await workspace.waitFor({state:'visible'});
     // First explicit save supplies a baseline for the undo/redo and save checks.
     await chooseNav(workspace,'settings');await waitStatus('已有译句表');await page.locator('#global-save').click();await waitStatus('已有译句表');
     await chooseNav(settings,'translation');await workspace.waitFor({state:'visible'});
     await verifyDriveSettings();continue;
   }
   await bind('/demo/books/a');assert.equal(reads.length,0);assert.equal(prepCalls.length,0);assert.equal(await tableOption(settings).count(),0);
   assert.equal(await nav(settings).locator('optgroup[label="SQL"] option:enabled').count(),0);
   await page.locator('#global-save').click();await page.waitForFunction(()=>localStorage.getItem('ocr2md.lab-translation.settings.json.v1')?.includes('/demo/books/a'));await waitStatus('尚无译句表');
   // Startup with no table stays in settings and performs no initialization.
   await page.reload({waitUntil:'domcontentloaded'});await settings.locator('.ag-row').first().waitFor();await waitStatus('尚无译句表');assert.equal(prepCalls.length,0);
   const beforeCancel=loads.length;
   await openSQL(settings,true);await dialog.getByRole('button',{name:'取消'}).click();assert.equal(await nav(settings).inputValue(),'settings');assert.equal(prepCalls.length,0);assert.equal(loads.length,beforeCancel);
   await init();await workspace.waitFor({state:'visible'});await count(4);
   assert.deepEqual(reads,['/demo/books/a']);assert.equal(prepCalls.length,1);assert.equal(await tableOption(workspace).count(),1);assert.deepEqual(await nav(workspace).locator('optgroup[label="SQL"] option').evaluateAll(xs=>xs.map(x=>x.value)),['translation']);assert.equal(await workspace.locator('.dv-content-container').count(),3);
   await openSQL(workspace);assert.equal(await dialog.getByRole('button',{name:'初始化译句表',exact:true}).isDisabled(),true);await dialog.getByRole('button',{name:'取消'}).click();assert.equal(await nav(workspace).inputValue(),'translation');assert.equal(prepCalls.length,1);
   assert.equal((await workspace.locator('#editor .cm-content .cm-line').first().textContent()),'# Heading');
   assert.equal(await workspace.locator('#editor .cm-content').getAttribute('contenteditable'),'false');
   assert.equal(await workspace.locator('.ocr-preview-md-scroll h1').textContent(),'Heading');assert.equal(await workspace.locator('#undo').isDisabled(),true);assert.equal(await workspace.locator('#redo').isDisabled(),true);
   assert.equal(await grid.locator('.ag-row [col-id="raw"]').count(),4);
   assert.equal(await grid.locator('.ag-row [col-id="raw"]').first().textContent(),'# Heading\n\n');
   assert.equal(await grid.locator('table').count(),0,'raw HTML is text, not rendered HTML');
   const openFilter=async()=>{await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>el.scrollLeft=320);const button=grid.locator('.ag-header-cell[col-id="type"] .ag-header-cell-filter-button');await button.waitFor();if(name==='iPad-WebKit')await button.tap();else await button.click();const pop=page.locator('.ocr-enum-filter[aria-label="type 筛选"]:visible');await pop.waitFor();return pop;};
   let popup=await openFilter();let cb=v=>popup.locator(`[data-filter-value="${v}"] input`);
   assert.equal(await cb('all').isChecked(),true);await cb('all').uncheck();await count(0);await cb('title').check();await count(1);await cb('text').check();await count(3);
   await page.keyboard.press('Escape');await chooseNav(workspace,'settings');await waitStatus('已有译句表');assert.equal(await settings.isVisible(),true);const beforeLoad=loads.length;await chooseNav(settings,'translation');await workspace.waitFor({state:'visible'});await count(3);assert.equal(loads.length,beforeLoad+1);assert.equal(prepCalls.length,1);
   popup=await openFilter();assert.equal(await cb('title').isChecked(),true);assert.equal(await cb('text').isChecked(),true);assert.equal(await cb('table_body').isChecked(),false);await cb('all').check();await count(4);await page.keyboard.press('Escape');
   if(crossFilterOnly){
     assert.deepEqual(errors,[]);
     console.log('TRANSLATION_CROSS_FILTER_BROWSER_PASS',name,'native Type all/multi/clear, reload and filter model retained');
     continue;
   }
   await chooseNav(workspace,'settings');await settings.waitFor({state:'visible'});await waitStatus('已有译句表');
   failed=true;await bind('/demo/books/b','译句表加载失败');assert.equal(await tableOption(settings).count(),0);await count(0);assert.equal(await workspace.isVisible(),false);
   await openSQL(settings);assert.equal(await dialog.getByRole('button',{name:'初始化译句表',exact:true}).isDisabled(),true);assert.equal(prepCalls.length,1);
   failed=false;await dialog.getByRole('button',{name:'重新检查'}).click();await waitStatus('尚无译句表');
   version=2;preparationFailed=true;await init();await waitStatus('SQL 初始化失败');assert.equal(await tableOption(settings).count(),0);await count(0);assert.equal(await workspace.isVisible(),false);
   preparationFailed=false;await openSQL(settings);await dialog.getByRole('button',{name:'重新检查'}).click();await waitStatus('尚无译句表');
   // Save the selected book before creating; saving is read-only discovery.
   await page.locator('#global-save').click();await page.waitForFunction(()=>localStorage.getItem('ocr2md.lab-translation.settings.json.v1')?.includes('/demo/books/b'));await waitStatus('尚无译句表');
   await init();
   await workspace.waitFor({state:'visible'});await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('可翻译 4 句'));
   await count(5);assert.equal(await tableOption(workspace).count(),1);
   assert.equal(reads.at(-1),'/demo/books/b');
   assert.equal(await workspace.locator('.dv-content-container').count(),3);
   const source=workspace.locator('#editor'),preview=workspace.locator('.ocr-preview-md-scroll');
   const sourceLines=await source.locator('.cm-line').allTextContents();
   assert.equal(sourceLines.join('\n'),withFormula.rows.map(r=>r.raw).join(''));
   assert.equal(await source.locator('.cm-content').getAttribute('contenteditable'),'false');
   assert.equal(await preview.locator('h1').textContent(),'Heading');
   assert.equal(await preview.locator('table td').first().textContent(),'Text');
   assert.equal(await preview.locator('.ocr-reviewed-inline-latex.translation-protected-preview').count(),1);
   assert.equal(await preview.locator('code.translation-protected-preview').count(),1);
   assert.equal(await preview.locator('.ocr-math.translation-protected-preview').count(),1);
   assert.equal(await preview.locator('h1.translation-protected-preview').count(),0);
   assert((await source.locator('.translation-protected-source').allTextContents()).join('').includes('$r_t$'));
   // AG -> source/preview, source -> AG, preview -> source/AG.
   await grid.locator('.ag-row [col-id="source_line"]').last().click();
   await page.waitForFunction(()=>[...document.querySelectorAll('#editor .translation-focus-source')].map(n=>n.textContent).join('').includes('$$x=1$$'));
   assert.equal(await preview.locator('.ocr-math.translation-focus-preview').count(),1);
   await source.locator('.cm-line').first().click();
   await page.waitForFunction(()=>document.querySelector('#workspace .ag-row-selected [col-id="source_line"]')?.textContent==='1');
   await preview.locator('table td').first().click();
   await page.waitForFunction(()=>document.querySelector('#workspace .ag-row-selected [col-id="source_line"]')?.textContent==='4');
   assert((await source.locator('.translation-focus-source').allTextContents()).join('').includes('<table>'));
   // WP04: same preview pane, independent CM6 Prompt state and history.
   const mode=workspace.locator('.ocr-preview-mode');
   assert.deepEqual(await mode.locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['md','prompt','json']);
   assert.equal(await workspace.locator('.ocr-detached-pdf-pane,.ocr-preview-split-toggle').count(),0);
   const settingsBefore=await page.evaluate(()=>localStorage.getItem('ocr2md.lab-translation.settings.json.v1'));
   const promptKey='ocr2md.lab-translation.prompt.md.v1';
   await mode.selectOption('prompt');
   const prompt=workspace.locator('.translation-prompt-editor');
   await prompt.waitFor({state:'visible'});
   assert.equal(await preview.isVisible(),false);
   assert.equal(await prompt.locator('.cm-content').getAttribute('contenteditable'),'true');
   assert.match(await prompt.locator('.cm-line').first().textContent(),/独立校译任务书/);
   assert.equal(await page.evaluate(key=>localStorage.getItem(key),promptKey),null);
   const promptGutter=scope=>scope.locator('.cm-gutters').evaluate(el=>{const c=getComputedStyle(el);return [c.backgroundColor,c.color,c.borderRightColor,c.borderRightWidth,c.fontFamily,c.fontSize];});
   assert.deepEqual(await promptGutter(prompt),await promptGutter(source));
   const showPromptParams=async(path=null)=>{
     await prompt.locator('.cm-scroller').evaluate(el=>el.scrollTop=el.scrollHeight);
     await page.waitForFunction(path=>[...document.querySelectorAll('.translation-prompt-editor .cm-line')].some(el=>el.textContent.includes(path?'input_json: '+JSON.stringify(path):'input_status: "不可执行')),path);
   };
   await showPromptParams();
   const paramLine=prompt.locator('.cm-line').filter({hasText:'task_id:'});
   const paramBefore=await paramLine.textContent();
   await paramLine.click();await page.keyboard.insertText('WP05A3_FORBIDDEN');
   assert.equal(await paramLine.textContent(),paramBefore);
   assert.equal(await workspace.locator('#prompt-undo').isDisabled(),true);
   assert((await prompt.locator('.cm-line').allTextContents()).some(line=>line.includes('target_language: "zh-CN"')));
   await prompt.locator('.cm-scroller').evaluate(el=>el.scrollTop=0);
   await page.waitForFunction(()=>document.querySelector('.translation-prompt-editor .cm-line')?.textContent.includes('独立校译任务书'));
   const initialLine=await prompt.locator('.cm-line').first().textContent();
   await prompt.locator('.cm-line').first().click();
   await page.keyboard.insertText('WP04draft');
   await page.waitForFunction(()=>document.querySelector('.translation-prompt-editor .cm-line')?.textContent.includes('WP04draft'));
   const copyButton=workspace.getByRole('button',{name:'复制 Prompt 到剪贴板',exact:true});
   const copiedDraft=await prompt.locator('.cm-line').first().textContent();
   const expectedDraft=DEFAULT_PROMPT.replace(DEFAULT_PROMPT.split('\n')[0],copiedDraft);
   const copyArtifact=await createTranslationJSON(prepared);
   await copyButton.click();await waitStatus('完整 Prompt 已复制到剪贴板');
   assert.deepEqual(await page.evaluate(()=>window.__promptClipboard.writes),[expectedDraft+createPromptParameters(copyArtifact,'/demo/books/b')]);
   assert.equal(await page.evaluate(key=>localStorage.getItem(key),promptKey),null);
   assert.equal(await workspace.locator('#prompt-undo').isEnabled(),true);
   await page.evaluate(()=>window.__promptClipboard.deny=true);
   await copyButton.click();await waitStatus('Prompt 复制失败');
   assert.equal(await page.evaluate(()=>window.__promptClipboard.writes.length),1);
   await page.evaluate(()=>window.__promptClipboard.deny=false);
   assert.equal(await copyButton.isEnabled(),true);
   assert.equal(await workspace.locator('#undo').isDisabled(),true);
   assert.equal(await workspace.locator('#redo').isDisabled(),true);
   assert.equal(await page.evaluate(key=>localStorage.getItem(key),promptKey),null);
   await workspace.locator('#prompt-undo').click();
   await page.waitForFunction(line=>document.querySelector('.translation-prompt-editor .cm-line')?.textContent===line,initialLine);
   await workspace.locator('#prompt-redo').click();
   await page.waitForFunction(()=>document.querySelector('.translation-prompt-editor .cm-line')?.textContent.includes('WP04draft'));
   await grid.locator('.ag-row [col-id="source_line"]').last().click();
   await page.waitForFunction(()=>[...document.querySelectorAll('#editor .translation-focus-source')].map(n=>n.textContent).join('').includes('$$x=1$$'));
   assert.equal(await mode.inputValue(),'prompt');
   await mode.selectOption('md');assert.equal(await preview.isVisible(),true);
   assert.equal(await prompt.isVisible(),false);
   assert.equal(await preview.locator('.ocr-math.translation-focus-preview').count(),1);
   assert.equal(await preview.locator('.ocr-math.translation-protected-preview').count(),1);
   await mode.selectOption('prompt');
   assert.match(await prompt.locator('.cm-line').first().textContent(),/WP04draft/);
   assert.equal(await workspace.locator('#prompt-undo').isEnabled(),true);
   await page.locator('#global-save').click();
   await page.waitForFunction(key=>localStorage.getItem(key)?.includes('WP04draft'),promptKey);
   assert(!(await page.evaluate(key=>localStorage.getItem(key),promptKey)).includes('本次任务参数（自动生成）'));
   assert.equal(await page.evaluate(()=>localStorage.getItem('ocr2md.lab-translation.settings.json.v1')),settingsBefore);
   assert.equal((await source.locator('.cm-line').allTextContents()).join('\n'),withFormula.rows.map(r=>r.raw).join(''));
   await mode.selectOption('json');
   const jsonHost=workspace.locator('.translation-json-preview'),exportButton=workspace.getByRole('button',{name:'导出 JSON',exact:true});
   await jsonHost.waitFor({state:'visible'});
   assert.equal(await preview.isVisible(),false);assert.equal(await prompt.isVisible(),false);
   assert.equal(await jsonHost.locator('.cm-content').getAttribute('contenteditable'),'false');
   assert.equal(await workspace.locator('#prompt-undo').isVisible(),false);assert.equal(await copyButton.isVisible(),false);
   assert.equal(await exportButton.isEnabled(),true);
   const expectedJSON=await createTranslationJSON(prepared);
   // CM6 may virtualize long documents; inspect the real visible start
   // and use the download event to verify every exported byte.
   assert.equal(await jsonHost.locator('.cm-line').first().textContent(),'{');
   assert.match((await jsonHost.locator('.cm-line').allTextContents()).join('\n'),/ocr2md-trans\/v1/);
   await exportButton.click();await waitStatus('JSON 已导出');
   assert.equal(exported.get('/demo/books/b'),expectedJSON.text);
   assert.equal(exports.at(-1).workspace,'/demo/books/b');assert.equal(browserDownloads,0);
   await mode.selectOption('prompt');await showPromptParams();
   assert.match(await prompt.locator('.cm-line').filter({hasText:'input_status:'}).textContent(),/不可执行/);
   await copyButton.click();await waitStatus('完整 Prompt 已复制到剪贴板');
   const savedBody=await page.evaluate(key=>localStorage.getItem(key),promptKey);
   assert.equal(await page.evaluate(()=>window.__promptClipboard.writes.at(-1)),savedBody+createPromptParameters(expectedJSON,'/demo/books/b',true));
   await mode.selectOption('json');
   exportConflict=true;await exportButton.click();await waitStatus('JSON 导出失败');
   assert.equal(exported.get('/demo/books/b'),expectedJSON.text);
   exportConflict=false;
   await mode.selectOption('prompt');await showPromptParams();
   assert.match(await prompt.locator('.cm-line').filter({hasText:'input_status:'}).textContent(),/不可执行/);
   await prompt.locator('.cm-scroller').evaluate(el=>el.scrollTop=0);
   await mode.selectOption('json');
   // WP05A2: reuse exact source gutter styles, and sync by compound identity.
   const gutterStyle=scope=>scope.locator('.cm-gutters').evaluate(el=>{
     const c=getComputedStyle(el);return [c.backgroundColor,c.color,c.borderRightColor,c.borderRightWidth,c.fontFamily,c.fontSize];
   });
   assert.deepEqual(await gutterStyle(jsonHost),await gutterStyle(source));
   const selectedJSON=jsonHost.locator('.translation-focus-json');
   assert.equal(await selectedJSON.count(),0,'non-exported math sentence has no JSON target');
   await grid.locator('.ag-row [col-id="source_line"]').first().click();
   await selectedJSON.waitFor();assert.equal((await selectedJSON.textContent()).trim(),'"text": '+JSON.stringify(prepared.rows[0].text));
   assert.equal(await selectedJSON.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(235, 163, 82, 0.18)');
   await source.locator('.cm-line').filter({hasText:'<table>'}).first().click();
   await page.waitForFunction(expected=>document.querySelector('.translation-focus-json')?.textContent.trim()===expected,'"text": '+JSON.stringify(prepared.rows.find(r=>r.source_line===4).text));
   await mode.selectOption('md');
   await source.locator('.cm-line').first().click();
   await mode.selectOption('json');
   await page.waitForFunction(expected=>document.querySelector('.translation-focus-json')?.textContent.trim()===expected,'"text": '+JSON.stringify(prepared.rows[0].text));
   await grid.locator('.ag-row [col-id="source_line"]').last().click();await page.waitForFunction(()=>!document.querySelector('.translation-focus-json'));
   console.log('TRANSLATION_WP05A2_BROWSER_PASS',name,'shared gutter, AG/source identity, hidden focus restore, non-exported clear');

   await mode.selectOption('prompt');
   await prompt.locator('.cm-scroller').evaluate(el=>el.scrollTop=0);
   await page.waitForFunction(()=>document.querySelector('.translation-prompt-editor .cm-line')?.textContent.includes('WP04draft'));
   assert.equal(await workspace.locator('#prompt-undo').isEnabled(),true);
   await mode.selectOption('md');
   console.log('TRANSLATION_WP05A_BROWSER_PASS',name,'JSON preview readonly, exact export, Prompt preserved');
   // WP04F6: only one AG view and one full RAW source, no hidden comparison editor.
   const agPicker=workspace.locator('.ocr-ag-module-select');
   assert.deepEqual(await agPicker.locator('option').allTextContents(),['原句表']);
   assert.equal(await agPicker.inputValue(),'original');
   await count(5);
   assert.equal(await workspace.locator('#prepared-editor,.translation-comparison-divider,.translation-source-comparison').count(),0);
   assert.equal(await workspace.locator('.ocr-source-pane .cm-editor').count(),1);
   assert.equal(await source.locator('.cm-lineNumbers').count(),1);
   assert.equal((await source.locator('.cm-line').allTextContents()).join('\n'),prepared.rows.map(r=>r.raw).join(''));
   assert.equal(await preview.locator('.ocr-math.translation-protected-preview').count(),1);
   // WP04F4: full left source, adopted boundary widget, darker protected text.
   assert.equal(await source.locator('.translation-final-boundary').count(),1);
   assert.equal(await source.locator('.translation-final-boundary').getAttribute('aria-label'),'最终句界 · MDLine 3 · 句 0');
   assert.equal(await source.locator('.translation-final-boundary').evaluate(el=>getComputedStyle(el,'::before').content),'"│"');
   const rawFormula=source.locator('.cm-line').filter({hasText:'$$x=1$$'});
   assert.equal(await rawFormula.count(),1);
   assert((await rawFormula.locator('.translation-protected-source').allTextContents()).join('').includes('$$x=1$$'));
   assert.equal(await rawFormula.locator('.translation-protected-source').first().evaluate(el=>getComputedStyle(el).color),'rgb(80, 94, 85)');
   // WP04F5: actual computed styles, not just CSS presence. Compare an
   // ordinary quote text node with scanner-protected content on the same line.
   const visual=await source.evaluate(root=>{
     const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
     const colorFor=(fragment,protectedOnly=false)=>{
       walker.currentNode=root;
       for(let node=walker.nextNode();node;node=walker.nextNode()){
         const parent=node.parentElement;
         if(!node.nodeValue.includes(fragment)||!!parent.closest('.translation-protected-source')!==protectedOnly)continue;
         const owner=parent.closest('.translation-protected-source')??parent;
         return {color:getComputedStyle(parent).color,background:getComputedStyle(owner).backgroundColor,shadow:getComputedStyle(owner).boxShadow};
       }
       return null;
     };
     return {quote:colorFor('B.'),math:colorFor('r',true),body:colorFor('Text')};
   });
   assert.equal(visual.quote?.color,'rgb(154, 167, 157)','V2 quoted prose must remain unchanged');
   assert.equal(visual.quote?.background,'rgba(0, 0, 0, 0)');
   assert.equal(visual.math?.color,'rgb(80, 94, 85)');
   assert.equal(visual.math?.background,'rgb(37, 48, 44)');
   assert.notEqual(visual.math?.shadow,'none');
   assert.equal(visual.body?.color,'rgb(211, 198, 170)');
   console.log('TRANSLATION_WP04F5_BROWSER_PASS',name,JSON.stringify(visual));
   // Verify actual AG cell-container overlay and both
   // reading focus surfaces on the same non-protected sentence.
   await grid.locator('.ag-row [col-id="source_line"]').first().click();
   await page.waitForFunction(()=>document.querySelector('#workspace .ag-row-selected[row-id="1:0"]')&&document.querySelector('#editor .translation-focus-source')&&document.querySelector('.ocr-preview-md-scroll .translation-focus-preview'));
   await page.mouse.move(0,0);
   const focus=await page.evaluate(()=>{
     const row=document.querySelector('#workspace .ag-row-selected[row-id="1:0"]');
     const source=document.querySelector('#editor .translation-focus-source');
     const preview=document.querySelector('.ocr-preview-md-scroll .translation-focus-preview');
     const overlays=[...row.querySelectorAll('.ag-grid-pinned-left-cells,.ag-grid-pinned-right-cells,.ag-grid-scrolling-cells')].filter(el=>el.getBoundingClientRect().width>0).map(el=>getComputedStyle(el,'::before').backgroundColor);
     return {row:overlays[0],overlays,source:getComputedStyle(source).backgroundColor,preview:getComputedStyle(preview).backgroundColor,
       theme:getComputedStyle(row).getPropertyValue('--ag-selected-row-background-color').trim()};
   });
   assert.equal(focus.row,'rgba(235, 163, 82, 0.18)',JSON.stringify(focus));
   assert(focus.overlays.length>0&&focus.overlays.every(color=>color===focus.row),JSON.stringify(focus));
   assert.equal(focus.source,focus.row,JSON.stringify(focus));
   assert.equal(focus.preview,focus.row,JSON.stringify(focus));
   // Wholly protected sentences remain in AG and full source/preview.
   await rawFormula.click();
   await page.waitForFunction(()=>[...document.querySelectorAll('#editor .translation-focus-source')].map(n=>n.textContent).join('').includes('$$x=1$$'));
   await grid.locator('.ag-row-selected[row-id="5:0"]').first().waitFor();
   assert.equal(await preview.locator('.ocr-math.translation-focus-preview').count(),1);
   await preview.locator('table td').first().click();
   await grid.locator('.ag-row-selected[row-id="4:0"]').first().waitFor();
   assert((await source.locator('.translation-focus-source').allTextContents()).join('').includes('<table>'));
   console.log('TRANSLATION_WP04F6_BROWSER_PASS',name,JSON.stringify(focus));
   const scroll=grid.locator('.ag-body-horizontal-scroll-viewport');
   // Reveal actual virtualized columns rather than assuming a fixed scroll position.
   async function revealColumn(id){
     const header=grid.locator('.ag-header-cell[col-id="'+id+'"]');
     const max=await scroll.evaluate(el=>el.scrollWidth-el.clientWidth);
     for(const x of [530,0,...Array.from({length:Math.ceil(max/80)+1},(_,i)=>Math.min(max,i*80))]){
       await scroll.evaluate((el,x)=>{el.scrollLeft=x;},x);
       await page.waitForTimeout(150);
       if(await header.count()){
         // The header itself can be wider than the available center pane.
         // Playwright performs actual scrolling and hit-testing on the
         // interactive filter button below, and all result assertions remain.
         return header;
       }
     }
     throw Error('Unable to reveal column '+id+' '+JSON.stringify(await grid.locator('.ag-header-cell').evaluateAll(xs=>xs.map(x=>x.getAttribute('col-id')))));
   }
   const transButton=(await revealColumn('translatable')).locator('.ag-header-cell-filter-button');
   await transButton.waitFor();
   if(name==='iPad-WebKit')await transButton.tap();else await transButton.click();
   const transPopup=page.locator('.ocr-enum-filter[aria-label="可翻译 筛选"]:visible');
   await transPopup.waitFor();
   const tcb=v=>transPopup.locator('[data-filter-value="'+v+'"] input');
   assert.equal(await tcb('all').isChecked(),true);
   await tcb('all').uncheck();await count(0);await tcb('否').check();await count(1);
   assert.equal(await grid.locator('.ag-row [col-id="source_line"]').textContent(),'5');
   await page.keyboard.press('Escape');
   await revealColumn('protected');
   await page.waitForFunction(()=>[...document.querySelectorAll('#workspace .ag-row [col-id="protected"]')].some(el=>el.textContent.includes('latex')&&el.textContent.includes('$$x=1$$')));
   await revealColumn('text');
   await page.waitForFunction(()=>[...document.querySelectorAll('#workspace .ag-row [col-id="text"]')].some(el=>el.textContent.includes('⟦P0⟧')));
   await chooseNav(workspace,'settings');await waitStatus('已有译句表');await chooseNav(settings,'translation');await workspace.waitFor({state:'visible'});await count(1);
   // AG filtering never changes the export.
   await mode.selectOption('json');
   await exportButton.click();await waitStatus('JSON 已存在且一致');
   assert.equal(exported.get('/demo/books/b'),expectedJSON.text);assert.equal(browserDownloads,0);
   console.log('TRANSLATION_WP05A4_BROWSER_PASS',name,'direct export fixed input_json, byte identity, conflict and repeat, no download');

   await chooseNav(workspace,'settings');await settings.waitFor({state:'visible'});await waitStatus('已有译句表');await bind('/demo/books/c');
   assert.equal(await nav(settings).locator('option[value="translation"]').count(),0);await count(0);
   assert.equal((await source.locator('.cm-content').textContent()).trim(),'');assert.equal(await preview.locator('h1').count(),0);
   assert.equal((await jsonHost.locator('.cm-content').textContent()).trim(),'');
   assert.equal(await workspace.locator('.translation-json-actions button').isDisabled(),true);
   await prompt.locator('.cm-scroller').evaluate(el=>el.scrollTop=el.scrollHeight);
   assert(!(await prompt.locator('.cm-content').textContent()).includes('/demo/books/b/trans/sentences.json'));

   assert.equal(prepCalls.length,3);
   // Reload: only the explicitly saved Prompt survives; history is session-local.
   await page.reload({waitUntil:'domcontentloaded'});
   await workspace.waitFor({state:'visible'});await count(5);assert.equal(prepCalls.length,3);assert.equal(loads.at(-1),'/demo/books/b');
   await workspace.locator('.ocr-preview-mode').selectOption('prompt');
   assert.match(await workspace.locator('.translation-prompt-editor .cm-line').first().textContent(),/WP04draft/);
   assert.equal(await workspace.locator('#prompt-undo').isDisabled(),true);
   assert.equal(await workspace.locator('#prompt-redo').isDisabled(),true);
   // Long document: the one full source retains stable navigation.
   await workspace.locator('.ocr-preview-mode').selectOption('md');
   version=3;await chooseNav(workspace,'settings');await waitStatus('已有译句表');await bind('/demo/books/d','已有译句表');assert.equal(await settings.isVisible(),true);await chooseNav(settings,'translation');
   await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('可翻译 76 句'));
   assert.equal(await workspace.locator('#prepared-editor').count(),0);
   assert.equal(await workspace.locator('.ocr-ag-module-select option').count(),1);
   await source.locator('.cm-scroller').evaluate(el=>{el.scrollTop=(el.scrollHeight-el.clientHeight)*.65;});
   await page.waitForFunction(()=>[...document.querySelectorAll('#editor .cm-line')].some(el=>/ROW_0[4-6]\d/.test(el.textContent)));
   const visible=source.locator('.cm-line').filter({hasText:/ROW_0[4-6]\d/}).first();
   await visible.click();
   await page.waitForFunction(()=>[...document.querySelectorAll('#editor .translation-focus-source')].some(el=>/ROW_0[4-6]\d/.test(el.textContent)));
   assert((await grid.locator('.ag-row-selected').count())>0);
   await workspace.locator('.ocr-preview-mode').selectOption('json');
   const selectedLong=workspace.locator('.translation-focus-json');
   await selectedLong.waitFor();assert.match(await selectedLong.textContent(),/ROW_0[4-6]\d/);
   await page.waitForFunction(()=>{const el=document.querySelector('.translation-focus-json'),sc=el?.closest('.cm-scroller');if(!sc)return false;const a=el.getBoundingClientRect(),b=sc.getBoundingClientRect();return a.bottom>b.top&&a.top<b.bottom;});
   await workspace.locator('.ocr-preview-mode').selectOption('prompt');
   await showPromptParams();
   await copyButton.click();await waitStatus('完整 Prompt 已复制到剪贴板');
   assert.equal(await page.evaluate(()=>window.__promptClipboard.writes.at(-1)),savedBody+createPromptParameters(await createTranslationJSON(longPrepared),'/demo/books/d'));
   console.log('TRANSLATION_WP05A5_BROWSER_PASS',name,'copy entire live Prompt, parameters, unsaved draft, rejection, history, current workspace');
   assert(!(await prompt.locator('.cm-content').textContent()).includes('/demo/books/b/trans/sentences.json'));
   assert((await page.evaluate(key=>localStorage.getItem(key),promptKey)).includes('WP04draft'));
   assert.equal(await workspace.locator('#prompt-undo').isDisabled(),true);
   await prompt.locator('.cm-scroller').evaluate(el=>el.scrollTop=0);
   console.log('TRANSLATION_WP05A3_BROWSER_PASS',name,'shared gutter, task path/language, generated section readonly, saved body preserved, runtime parameters follow book');
   await workspace.locator('.ocr-preview-mode').selectOption('md');
   // Late response for another authorized book cannot repopulate the new empty book.
   await chooseNav(workspace,'settings');await waitStatus('已有译句表');
   let release,started;const promise=new Promise(r=>release=r),seen=new Promise(r=>started=r);late={path:'/demo/books/b',promise,started};
   await adopt('/demo/books/b');await seen;await bind('/demo/books/c');release();late=null;await sleep(200);
   assert.equal(await tableOption(settings).count(),0);await count(0);assert.equal((await source.locator('.cm-content').textContent()).trim(),'');
   denied=true;await bind('/demo/books/d','工作区文件读写验证失败');assert.equal(await nav(settings).locator('optgroup[label="SQL"]').count(),0);
   denied=false;await bind('/demo/books/d','已有译句表');await chooseNav(settings,'translation');await workspace.waitFor({state:'visible'});assert.equal(prepCalls.length,3);
   await verifyDriveSettings();
   console.log('TRANSLATION_WP05A1_BROWSER_PASS',name,'SQL group modal, cancel/keyboard/touch, no fake table, GET-only restore and switching, no automatic POST, stale/denied/late cleared',JSON.stringify({loads,prepCalls:prepCalls.length}));
   console.log('TRANSLATION_WP04_BROWSER_PASS' ,name,'three panes, independent Prompt, undo/redo, save/reload, reading preserved');
   console.log('TRANSLATION_WP04F1_BROWSER_PASS',name,'one init, one table, raw/text/refill, filter, stale refusal, source/preview and Prompt preserved');
   assert.deepEqual(errors,[]);console.log('TRANSLATION_WP01_BROWSER_PASS',name,'bind/init/raw/readonly/native all/multi/refresh/change/failure/retry',JSON.stringify({reads,probes}));
  }finally{await browser.close();}
 }
}finally{server.kill('SIGTERM');}
