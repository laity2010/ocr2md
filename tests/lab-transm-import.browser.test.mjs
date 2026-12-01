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
   const source_rows=[{source_line:1,sentence_index:0,raw:'# Intro\n',translatable:false,protected:[]},{source_line:2,sentence_index:0,raw:'Heding! abc?\n',translatable:true,protected:[]},{source_line:3,sentence_index:0,raw:'Second line.\n',translatable:true,protected:[]}];
   const saved=new Map();
   const existing=path=>({rows:[base(path),{...base(path),AI_ID:'muse',corrected:'Heading abc?\n'}],stale_rows:[{...base(path),fingerprint:'f'.repeat(64)}]});
   saved.set('/demo/books/c',{...existing('/demo/books/c'),rows:[base('/demo/books/c'),{...base('/demo/books/c'),AI_ID:'muse',corrected:'Heading abc?\n'},{...base('/demo/books/c'),AI_ID:'gemini',corrected:'Heading ab?\n'}]});
   const scrollPath='/demo/books/scroll';
   const longRaw='The original sentence has several words for scrolling and comparison. '.repeat(50).trimEnd()+'\n';
   const scrollSource=[{source_line:2,sentence_index:0,raw:longRaw,translatable:true,protected:[]},{source_line:3,sentence_index:0,raw:'Short disputed text.\n',translatable:true,protected:[]}];
   const longAnswer=(ai,n)=>({...base(scrollPath),AI_ID:ai,corrected:('The '+ai+' corrected sentence has words for comparison. ').repeat(n).trimEnd()+'\n'});
   saved.set(scrollPath,{rows:[longAnswer('gpt',65),longAnswer('muse',35),longAnswer('gemini',50),...['gpt','muse','gemini'].map(ai=>({...base(scrollPath),AI_ID:ai,source_line:3,corrected:'Short '+ai+' text.\n'}))],stale_rows:[]});
   await page.route('**/labs/lab-frame/api/workspace-io/session',r=>r.fulfill({json:{authorized:true}}));
   await page.route('**/labs/lab-frame/api/workspace-io/roots',r=>r.fulfill({json:{allowedRoots:['/demo/books']}}));
   await page.route('**/labs/lab-frame/api/workspace-io/browse?*',r=>{const path=new URL(r.request().url()).searchParams.get('path');return r.fulfill({json:{path,children:path==='/demo/books'?['a','b','c','d','scroll'].map(name=>({name,path:'/demo/books/'+name})):[]}});});
   await page.route('**/labs/lab-frame/api/workspace-io/probe',r=>{probes.push(r.request().postDataJSON().workspace);return denied?r.fulfill({status:403,json:{error:'denied'}}):r.fulfill({json:{verified:true,readable:true,writable:true}});});
   const revision=path=>createHash('sha256').update(JSON.stringify(saved.get(path)??null)).digest('hex');
   await page.route('**/labs/lab-transm/api/transm/**',async r=>{
     const u=new URL(r.request().url()),operation=u.pathname.split('/').at(-1);
     if(operation==='load'){
       assert.equal(r.request().method(),'GET');const path=u.searchParams.get('workspace');loads.push(path);
       if(path.endsWith('/a'))return r.fulfill({status:409,json:{error:'请先初始化译句表'}});
       const v=saved.get(path),reply={schema:'ocr2md-transm/v1',state:v?'ready':'missing',task_id:task(path),source_rows:v?(path===scrollPath?scrollSource:source_rows):[],rows:v?.rows??[],stale_rows:v?.stale_rows??[],adoption_revision:revision(path)};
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
   async function checkRows(three=false){
     const count=three?4:3,ids=three?['gemini','gpt','muse']:['gpt','muse'];
     await waitStatus('✓ 翻译表 · '+count+' 条');
     await workspace.waitFor({state:'visible'});
     assert.equal(await nav(workspace).inputValue(),'transm');
     assert.equal(await workspace.locator('.ocr-outline-pane,.ocr-ag-toolbar,.ag-root-wrapper').count(),0);
     const all=workspace.getByRole('checkbox',{name:'全部',exact:true});
     assert.equal(await all.isChecked(),false);assert.equal(await all.isDisabled(),false);
     assert.deepEqual(await workspace.locator('#editor .cm-line').allTextContents(),['Heding! abc?','']);
     const gutter=()=>workspace.locator('#editor .cm-lineNumbers .cm-gutterElement').evaluateAll(nodes=>nodes.filter(n=>n.style.visibility!=='hidden').map(n=>n.textContent).filter(Boolean));
     assert.deepEqual(await gutter(),['2']);
     assert.equal(await workspace.locator('.dv-content-container').count(),3);
     assert.deepEqual(await workspace.locator('[data-ai-pane]').evaluateAll(nodes=>nodes.map(n=>n.dataset.aiPane).sort()),ids);
     assert.equal(await workspace.locator('.ocr-detached-pdf-pane,.ocr-preview-pdf-host').count(),0);
     const preview=workspace.locator('#transm-md-preview');
     assert.equal(await preview.count(),1);
     assert.equal(await preview.locator('p').textContent(),'Heding! abc?');
     assert.equal(await preview.locator('.transm-preview-active').count(),1);
     const legend=workspace.locator('.transm-correction-legend');
     assert.equal(await legend.count(),1);
     assert.equal(await legend.evaluate(el=>el.closest('[data-ai-pane]').dataset.aiPane),ids[0]);
     assert.equal(await legend.evaluate(el=>el.parentElement.classList.contains('ocr-source-file-toolbar')),true);
     assert.deepEqual(await legend.locator('.transm-legend-item').allTextContents(),['+一致增加','−一致删除','+分歧增加','−分歧删除']);
     assert.deepEqual(await legend.locator('.transm-legend-item>span').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundColor)),['rgb(65, 99, 66)','rgb(87, 60, 57)','rgb(116, 96, 44)','rgb(99, 80, 120)']);

     const layout=await workspace.evaluate(el=>{
       const rect=s=>el.querySelector(s).getBoundingClientRect().toJSON();
       return {source:rect('#editor'),preview:rect('.transm-md-pane'),ai:[...el.querySelectorAll('[data-ai-pane]')].map(n=>n.getBoundingClientRect().toJSON()),width:el.clientWidth,height:el.clientHeight};
     });
     assert(Math.abs(layout.source.x-layout.preview.x)<6,JSON.stringify(layout));
     assert(layout.preview.y>=layout.source.bottom-4,JSON.stringify(layout));
     assert(Math.abs(layout.preview.height/layout.height-.5)<.10,JSON.stringify(layout));
     assert(Math.abs(layout.preview.bottom-layout.height-layout.ai[0].y)<12,JSON.stringify(layout));
     assert(layout.preview.height>60,JSON.stringify(layout));
     assert(layout.ai.every(r=>r.right<=layout.source.x+3),JSON.stringify(layout));
     assert(Math.abs(layout.source.width/layout.width-.4)<.075,JSON.stringify(layout));
     assert(Math.max(...layout.ai.map(r=>r.height))-Math.min(...layout.ai.map(r=>r.height))<20,JSON.stringify(layout));
     if(three){
       const vp=page.viewportSize();
       await page.setViewportSize({width:vp.width+100,height:vp.height-80});
       const filled=()=>{const root=document.querySelector('#workspace'),p=root.querySelector('.transm-md-pane').getBoundingClientRect(),r=root.getBoundingClientRect();return Math.abs(p.bottom-r.bottom)<12&&Math.abs(p.width/r.width-.4)<.075&&Math.abs(p.height/r.height-.5)<.10;};
       await page.waitForFunction(filled);
       await page.setViewportSize(vp);
       await page.waitForFunction(filled);
     }
     for(const id of ids){
       const pane=workspace.locator('[data-ai-pane="'+id+'"]');
       const marks=(kind,state)=>pane.locator('.cm-content .transm-correction-'+kind+'.transm-correction-'+state);
       const corrected=id==='gpt'?'Heading abc.':id==='muse'?'Heading abc?':'Heading ab?';
       assert.deepEqual(await pane.locator('.cm-line.transm-review-section-label').allTextContents(),['校正句','原句']);
       assert.equal(await pane.locator('.cm-content').evaluate(el=>el.cmTile.root.view.state.doc.toString()),'校正句\n'+corrected+'\n原句\nHeding! abc?\n');
       const lines=pane.locator('.cm-line');
       assert.equal(await lines.nth(1).evaluate(el=>{const copy=el.cloneNode(true);copy.querySelectorAll('.transm-correction-removed').forEach(n=>n.remove());return copy.textContent;}),corrected);
       assert.equal(await lines.nth(3).textContent(),'Heding! abc?');
       assert.equal(await lines.nth(3).locator('.transm-correction-added,.transm-correction-removed').count(),0);
       assert.equal(await lines.nth(1).locator('.transm-correction-removed').count(),id==='muse'?1:2);
       assert.equal(await lines.nth(1).locator('.transm-correction-removed').first().evaluate(el=>getComputedStyle(el).textDecorationLine),'line-through');
       assert.equal(await pane.getByRole('checkbox',{name:'采用 '+id}).isChecked(),false);
       assert.equal(await marks('added','agreed').textContent(),'a');
       assert.equal(await marks('removed','agreed').textContent(),'!');
       assert.equal(await marks('added','agreed').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(65, 99, 66)');
       assert.equal(await marks('removed','agreed').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(87, 60, 57)');
       if(id==='gpt'){
         assert.equal(await marks('added','disputed').textContent(),'.');
         assert.equal(await marks('removed','disputed').textContent(),'?');
         assert.equal(await marks('added','disputed').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(116, 96, 44)');
         assert.equal(await marks('removed','disputed').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(99, 80, 120)');
       }else if(id==='muse'){
         assert.equal(await marks('added','disputed').count(),0);assert.equal(await marks('removed','disputed').count(),0);
       }else assert.equal(await marks('removed','disputed').textContent(),'c');
       assert.equal(await pane.getByRole('checkbox',{name:'采用 '+id}).isDisabled(),false);
     }
     const before=requests.length;
     const choose=id=>workspace.getByRole('checkbox',{name:'采用 '+id,exact:true});
     const sourceText=()=>workspace.locator('#editor .cm-line').allTextContents();
     // Position the caret inside the unchanged word. Whole-MDLine replacement
     // used to collapse this caret to the start of the paragraph.
     const caret=()=>workspace.locator('#editor .cm-content').evaluate(el=>el.cmTile.root.view.state.selection.main.head);
     await workspace.locator('#editor .cm-content').evaluate(el=>el.cmTile.root.view.dispatch({selection:{anchor:10}}));
     assert.equal(await caret(),10);
     await choose('gpt').check();
     assert.equal(await caret(),10);
     assert.deepEqual(await sourceText(),['Heading abc.','']);assert.deepEqual(await gutter(),['2']);
     assert.equal(await preview.locator('p').textContent(),'Heading abc.');
     assert.equal(await choose('muse').isChecked(),false);
     await choose('muse').check();
     assert.equal(await caret(),10);
     assert.deepEqual(await sourceText(),['Heading abc?','']);assert.equal(await choose('gpt').isChecked(),false);
     assert.equal(await preview.locator('p').textContent(),'Heading abc?');
     await workspace.locator('#undo').click();
     assert.deepEqual(await sourceText(),['Heading abc.','']);
     assert.equal(await choose('gpt').isChecked(),true);
     assert.equal(await preview.locator('p').textContent(),'Heading abc.');
     await workspace.locator('#redo').click();
     assert.deepEqual(await sourceText(),['Heading abc?','']);
     assert.equal(await choose('muse').isChecked(),true);
     assert.equal(await preview.locator('p').textContent(),'Heading abc?');
     if(three){
       await choose('gemini').check();
       assert.deepEqual(await sourceText(),['Heading ab?','']);
       assert.equal(await preview.locator('p').textContent(),'Heading ab?');
       assert.equal(await choose('muse').isChecked(),false);
       await workspace.locator('#undo').click();
       assert.deepEqual(await sourceText(),['Heading abc?','']);
       assert.equal(await choose('muse').isChecked(),true);
     }
     await all.check();
     assert.deepEqual(await sourceText(),['# Intro','Heading abc?','Second line.','']);
     assert.equal(await preview.locator('h1').textContent(),'Intro');
     assert.equal((await preview.locator('p').innerText()).replace(/\s+/g,' ').trim(),'Heading abc? Second line.');
     await workspace.locator('#editor .cm-line').nth(2).click();
     await page.waitForFunction(()=>document.querySelector('[aria-label="采用 gpt"]').disabled);
     assert.equal(await choose('muse').isChecked(),false);
     await workspace.locator('#editor .cm-line').nth(1).click();
     await page.waitForFunction(()=>document.querySelector('[aria-label="采用 muse"]').checked);
     await choose('muse').uncheck();
     assert.deepEqual(await sourceText(),['# Intro','Heding! abc?','Second line.','']);
     assert.equal((await preview.locator('p').innerText()).replace(/\s+/g,' ').trim(),'Heding! abc? Second line.');
     await preview.locator('h1').click();
     await page.waitForFunction(()=>document.querySelector('[aria-label="采用 gpt"]').disabled);
     assert.equal(await workspace.locator('#editor .ocr-sb-active-line').first().textContent(),'# Intro');
     assert.equal(await preview.locator('h1.transm-preview-active').count(),1);
     await all.uncheck();
     assert.deepEqual(await sourceText(),['Heding! abc?','']);assert(requests.slice(before).every(r=>r.operation==='adopt'));
     assert.equal(await preview.locator('p').textContent(),'Heding! abc?');
     assert.equal(await preview.locator('h1').count(),0);
     await all.check();
     await page.waitForFunction(()=>document.querySelectorAll('#editor .cm-line').length===4);
     assert.deepEqual(await workspace.locator('#editor .cm-line').allTextContents(),['# Intro','Heding! abc?','Second line.','']);
     assert.deepEqual(await gutter(),['1','2','3','4']);
     await workspace.locator('#editor .cm-line').nth(2).click();
     await page.waitForFunction(()=>[...document.querySelectorAll('#workspace [data-ai-pane] .cm-content')].every(el=>el.textContent.includes('缺失句')));
     assert.equal(await workspace.locator('[data-ai-pane] .cm-content .transm-correction-added,[data-ai-pane] .cm-content .transm-correction-removed').count(),0);
     await preview.locator('p').click();
     await page.waitForFunction(()=>document.querySelector('[data-ai-pane="gpt"] .cm-content .transm-correction-added.transm-correction-agreed')?.textContent==='a');
     await all.uncheck();
     await page.waitForFunction(()=>document.querySelectorAll('#editor .cm-line').length===2);
     assert.deepEqual(await gutter(),['2']);assert(requests.slice(before).every(r=>r.operation==='adopt'));
     await page.locator('#global-save').click();
     await waitStatus('已保存');
   }
   await settings.locator('.ag-row').first().waitFor().catch(e=>{console.error('STARTUP',errors);throw e;});assert.equal(await settings.locator('.ag-row').count(),4);
   assert.equal(await nav(settings).locator('optgroup[label="transm"]').count(),0);assert.equal(loads.length,0);
   await bind('/demo/books/a','翻译表加载失败');await openTransm(settings);await info('请先初始化');assert(await button('增量导入').isDisabled());await button('取消').click();assert.equal(requests.length,0);
   await bind('/demo/books/b','尚无翻译表');await openTransm(settings);await info('预检完成');
   assert.equal(await modal.getByLabel('导入方式').inputValue(),'incremental');
   assert.match(await modal.locator('.translation-transm-report').textContent(),/bad.json.*占位符缺失/);
   await button('取消').click();assert.equal(requests.filter(x=>x.operation==='import').length,0);
   await openTransm(settings);await info('预检完成');await modal.getByLabel('导入方式').selectOption('full');await info('预检完成');assert.equal(requests.at(-1).mode,'full');
   await button('全量初始化').click();await info('导入未确认');assert(await button('全量初始化').isDisabled());
   await button('重新扫描').click();await info('预检完成');
   await modal.getByLabel('导入方式').selectOption('incremental');await info('预检完成');
   await button('增量导入').click();await info('导入完成');await button('关闭').click();
   await option(settings).waitFor({state:'attached'});
   await chooseNav(settings,'transm');await checkRows();
   await openTransm(workspace);await info('没有需要写入');assert(await button('增量导入').isDisabled());
   // Even with byte-identical answers and no saved marks, full init clears
   // the current CM6 undo history, despite unchanged server revision.
   assert.equal(await workspace.locator('#undo').isDisabled(),false);
   await modal.getByLabel('导入方式').selectOption('full');await info('请确认导入');assert.match(await modal.locator('.translation-transm-report').textContent(),/更新 0/);
   assert.equal(await button('全量初始化').isEnabled(),true);
   await button('全量初始化').click();await info('导入完成');await button('关闭').click();await waitStatus('✓ 翻译表 ·');
   assert.equal(await workspace.locator('#undo').isDisabled(),true);assert.equal(await workspace.locator('#redo').isDisabled(),true);
   await checkRows();
   await chooseNav(workspace,'settings');await waitStatus('已有翻译表');
   // Wait for actual explicit settings persistence, not the previous table status.
   await page.locator('#global-save').click();
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('ocr2md.lab-transm.settings.json.v1')||'{}').settings?.['workspace.dataDirectory']?.value==='/demo/books/b');
   await waitStatus('已有翻译表');
   await chooseNav(settings,'transm');
   await workspace.getByRole('checkbox',{name:'采用 gpt',exact:true}).check();
   await waitStatus('校正采用已保存');
   assert.equal(saved.get('/demo/books/b').rows.find(x=>x.AI_ID==='gpt').adopted_corrected,1);
   const beforeReload=requests.length;
   await page.reload({waitUntil:'domcontentloaded'});
   await workspace.waitFor({state:'visible'}).catch(async error=>{
     console.log('RELOAD_STATE',await page.locator('#status').textContent(),JSON.stringify({probes,loads,errors}));throw error;
   });
   await waitStatus('✓ 翻译表 ·');
   assert.equal(requests.length,beforeReload,'startup restoration is GET only');
   const persisted=workspace.getByRole('checkbox',{name:'采用 gpt',exact:true});
   assert.equal(await persisted.isChecked(),true);
   assert.equal(await workspace.locator('#transm-md-preview p').textContent(),'Heading abc.');
   assert.equal(await workspace.locator('#undo').isDisabled(),true);
   // Full initialization with identical answer bytes clears saved marks
   // and reprojects RAW; scanning or cancelling must not clear them.
   await openTransm(workspace);await info('没有需要写入');await modal.getByLabel('导入方式').selectOption('full');await info('请确认导入');
   assert.match(await modal.locator('.translation-transm-report').textContent(),/重置采用标记 1/);
   assert.equal(saved.get('/demo/books/b').rows.find(x=>x.AI_ID==='gpt').adopted_corrected,1);
   await button('取消').click();assert.equal(await persisted.isChecked(),true);
   await openTransm(workspace);await info('没有需要写入');await modal.getByLabel('导入方式').selectOption('full');await info('请确认导入');
   await button('全量初始化').click();await info('导入完成');await button('关闭').click();await waitStatus('✓ 翻译表 ·');
   assert.equal(await persisted.isChecked(),false);
   assert.equal(await workspace.locator('#transm-md-preview p').textContent(),'Heding! abc?');
   assert.equal(await workspace.locator('#undo').isDisabled(),true);
   assert.equal(await workspace.locator('#redo').isDisabled(),true);
   assert.equal(saved.get('/demo/books/b').rows.find(x=>x.AI_ID==='gpt').adopted_corrected,0);
   await persisted.check();await waitStatus('校正采用已保存');
   // Failed idle save retains the new choice and allows explicit retry.
   failAdopt=true;
   await persisted.uncheck();
   await waitStatus('尚未确认保存');
   assert.equal(await workspace.locator('#transm-md-preview p').textContent(),'Heding! abc?');
   assert.equal(await workspace.locator('#undo').isDisabled(),false);
   failAdopt=false;await page.locator('#global-save').click();await waitStatus('校正采用已保存');
   assert.equal(saved.get('/demo/books/b').rows.find(x=>x.AI_ID==='gpt').adopted_corrected,0);
   await chooseNav(workspace,'settings');await waitStatus('已有翻译表');
   await chooseNav(settings,'transm');await checkRows();
   await chooseNav(workspace,'settings');await waitStatus('已有翻译表');
   // Delay an old directory's load, change directory, then release old result.
   let release,started;const promise=new Promise(r=>release=r),startedPromise=new Promise(r=>started=r);hold={path:'/demo/books/c',promise,started};
   await adopt('/demo/books/c');await startedPromise;
   await bind('/demo/books/d','尚无翻译表');release();await sleep(200);assert.equal(await option(settings).count(),0);
   await bind('/demo/books/c','已有翻译表');await chooseNav(settings,'transm');await checkRows(true);
   failAdopt=true;await workspace.getByRole('checkbox',{name:'采用 gpt',exact:true}).check();
   await chooseNav(workspace,'settings');await waitStatus('旧目录采用尚未确认保存');
   const probeCount=probes.length;
   await adopt('/demo/books/d');await waitStatus('旧目录采用尚未确认保存');
   assert.equal(probes.length,probeCount,'failed old-directory save blocks new-directory probe');
   assert.equal(await option(settings).count(),0);
   failAdopt=false;await page.locator('#global-save').click();await waitStatus('尚无翻译表');
   assert.equal(probes.at(-1),'/demo/books/d');
   assert.equal(saved.get('/demo/books/c').rows.find(x=>x.AI_ID==='gpt').adopted_corrected,1);
   assert(!requests.some(x=>x.operation==='adopt'&&x.workspace==='/demo/books/d'));
   await bind('/demo/books/c','已有翻译表');await chooseNav(settings,'transm');await waitStatus('✓ 翻译表 · 4 条');
   assert.equal(await workspace.getByRole('checkbox',{name:'采用 gpt',exact:true}).isChecked(),true);
   await workspace.getByRole('checkbox',{name:'采用 gpt',exact:true}).uncheck();
   await page.locator('#global-save').click();await waitStatus('已保存');
   await chooseNav(workspace,'settings');await waitStatus('已有翻译表');
   await bind(scrollPath,'已有翻译表');await chooseNav(settings,'transm');await waitStatus('✓ 翻译表 · 6 条');
   const getScroll=ai=>workspace.locator('[data-ai-pane="'+ai+'"] .cm-scroller');
   const scrollState=()=>page.evaluate(()=>{
    return [...document.querySelectorAll('#workspace [data-ai-pane] .cm-scroller')].map(el=>{
     const view=el.querySelector('.cm-content').cmTile.root.view;
     const pos=view.state.doc.toString().lastIndexOf('\n原句\n')+1;
     return {id:el.closest('[data-ai-pane]').dataset.aiPane,top:el.scrollTop,max:el.scrollHeight-el.clientHeight,
      original:el.scrollTop+view.documentTop-el.getBoundingClientRect().top+view.lineBlockAt(pos).top};
    });
   });
   await page.waitForFunction(()=>[...document.querySelectorAll('[data-ai-pane] .cm-scroller')].every(el=>el.scrollHeight-el.clientHeight>200));
   const initial=await scrollState();
   assert.equal(initial.length,3);assert(initial.every(x=>x.original>50&&x.max-x.original>50));
   assert(new Set(initial.map(x=>Math.round(x.original))).size>1,'fixture must have unequal corrected heights');
   const writesBefore=requests.length;
   const rightBefore=await workspace.locator('#editor .cm-scroller').evaluate(el=>el.scrollTop);
   const drive=async(ai,section,progress)=>{
    // Native gesture ownership plus the browser's actual asynchronous scroll event.
    // Synthetic gesture makes this deterministic on headless WebKit; do not call group internals.
    await getScroll(ai).evaluate((el,{section,progress})=>{
     const view=el.querySelector('.cm-content').cmTile.root.view;
     const pos=view.state.doc.toString().lastIndexOf('\n原句\n')+1;
     const anchor=el.scrollTop+view.documentTop-el.getBoundingClientRect().top+view.lineBlockAt(pos).top;
     const max=el.scrollHeight-el.clientHeight;
     el.dispatchEvent(new Event('touchstart',{bubbles:true}));
     el.scrollTop=section==='original'?anchor+(max-anchor)*progress:anchor*progress;
    },{section,progress});
    await page.waitForFunction(({section,progress})=>[...document.querySelectorAll('#workspace [data-ai-pane] .cm-scroller')].every(el=>{
     const v=el.querySelector('.cm-content').cmTile.root.view;
     const pos=v.state.doc.toString().lastIndexOf('\n原句\n')+1;
     const anchor=el.scrollTop+v.documentTop-el.getBoundingClientRect().top+v.lineBlockAt(pos).top,max=el.scrollHeight-el.clientHeight;
     const expected=section==='original'?anchor+(max-anchor)*progress:anchor*progress;
     return Math.abs(el.scrollTop-expected)<10;
    }),{section,progress});
   };
   // Every pane can take over. Headings and each section's relative progress
   // match even when text length and wrapped line count differ.
   await drive('gpt','original',0);await drive('gemini','original',.5);await drive('muse','corrected',.5);
   await drive('muse','original',.5);
   const beforeFocus=await scrollState();assert(beforeFocus.every(x=>x.top>0));
   await sleep(150);assert.deepEqual((await scrollState()).map(x=>Math.round(x.top)),beforeFocus.map(x=>Math.round(x.top)));
   assert.equal(await workspace.locator('#editor .cm-scroller').evaluate(el=>el.scrollTop),rightBefore);
   assert.equal(requests.length,writesBefore,'scrolling is viewport-only');
   await workspace.locator('#editor .cm-content').evaluate(el=>{const v=el.cmTile.root.view;v.dispatch({selection:{anchor:v.state.doc.line(2).from},scrollIntoView:true});});
   await page.waitForFunction(()=>[...document.querySelectorAll('#workspace [data-ai-pane] .cm-scroller')].every(el=>el.scrollTop<=1&&el.textContent.includes('Short disputed text.')));
   assert.equal(requests.length,writesBefore);
   await chooseNav(workspace,'settings');await waitStatus('已有翻译表');
   denied=true;await bind('/demo/books/d','工作区文件读写验证失败');assert.equal(await nav(settings).locator('optgroup[label="transm"]').count(),0);
   assert.equal(requests.filter(x=>x.operation==='import').length,4);assert.deepEqual(forbidden,[]);assert.deepEqual(errors,[]);
   console.log('LAB_TRANSM_IMPORT_BROWSER_PASS',name,'existing rows, both modes, failure, cancel, reload, directory isolation');
  }finally{await browser.close();}
 }
}finally{server.kill('SIGTERM');}
