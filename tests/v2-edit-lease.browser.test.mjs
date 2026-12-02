/** WP09B2 real V2 HTTP + real two-origin CM6, isolated SQLite. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium,webkit} from 'playwright';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {makePDF} from './v2-pdf-fixture.mjs';
const pdfRegression=process.env.WP09C2P==='1';
for(const [name,engine] of [['chromium',chromium],['ipad-webkit',webkit]]){
 const proc=spawn('python3',['tests/test_v2_edit_lease_http.py','--serve'],{stdio:['ignore','pipe','inherit']});
 const lines=createInterface({input:proc.stdout});
 let browser;
 try{
  const cfg=await new Promise((resolve,reject)=>{lines.once('line',line=>{try{resolve(JSON.parse(line));}catch(e){reject(e);}});proc.once('exit',code=>reject(Error('fixture exit '+code)));});
  if(pdfRegression)writeFileSync(join(cfg.folder,'lease-test.pdf'),makePDF(cfg.pageSizes));
  browser=await engine.launch({headless:true});
  const openMode=async page=>{
   if(await page.locator('#workspace').isVisible()){
    await page.locator('#workspace .ocr-source-file-select').evaluate(el=>{el.value='settings';el.dispatchEvent(new Event('change',{bubbles:true}));});
   }
   await page.locator('#settings-workspace').waitFor({state:'visible'});
   await page.locator('#settings-workspace .ag-row[row-id="workspace.dataDirectory"]').click();
   const check=page.getByRole('checkbox',{name:'以独占形式打开 SQL'});
   await check.waitFor({state:'visible'});
   await page.waitForFunction(()=>!document.querySelector('#v2-edit-right').disabled);
   assert.equal(await page.locator('#v2-edit-right').evaluate(el=>el.closest('#settings-workspace')!==null),true);
   assert.equal(await page.locator('#v2-edit-right').getAttribute('type'),'checkbox');
   assert.equal(await page.locator('#status + #v2-edit-right').count(),0);
   return check;
  };
  const backToBook=async page=>{
   if(await page.locator('#settings-workspace').isVisible()){
    await page.locator('#settings-workspace .ocr-source-file-select').evaluate(el=>{el.value='sql:logical_block';el.dispatchEvent(new Event('change',{bubbles:true}));});
   }
   await page.locator('#workspace').waitFor({state:'visible'});
  };
  const clickRight=async page=>{
   const check=await openMode(page);
   await check.click();
   await page.waitForFunction(()=>!document.querySelector('#v2-edit-right').disabled);
   const state=await check.isChecked();
   assert.equal(state,await page.locator('#workspace #editor').evaluate(el=>!el.v2SourcePort.getState().readOnly));
   await backToBook(page);
  };
  const boot=async(host,exclusive=true)=>{
   const url='http://'+host+':'+cfg.port+'/labs/lab-ocr-v2/';
   const page=await browser.newPage({viewport:{width:1180,height:850},hasTouch:true,...(name==='ipad-webkit'?{userAgent:'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
   await page.context().addCookies([{name:'fixture',value:'allowed',url}]);
   await page.addInitScript(folder=>localStorage.setItem('ocr2md.lab-ocr-v2-frame.settings.json.v1',JSON.stringify({settings:{
    'globalUi.font.family':{key:'family',category1:'全局 UI',category2:'字体',comment:'Sarasa',value:'Sarasa',range:{kind:'readonly'}},
    'globalUi.font.size':{key:'size',category1:'全局 UI',category2:'字体',comment:'字号',value:16,range:{min:8,max:32,step:1}},
    'workspace.dataDirectory':{key:'dataDirectory',category1:'工作区',category2:'目录',comment:'资料目录绑定',value:folder,range:{kind:'server-directory'}}
   }})),cfg.folder);
   if(exclusive!=='auto')await page.addInitScript(value=>sessionStorage.setItem('ocr2md.v2.open-exclusive',String(value)),exclusive);
   await page.route('https://cdn-mineru.openxlab.org.cn/**',r=>r.abort());
   let resumePDF,markRequested,pdfRequested,mapReads=0;
   if(pdfRegression){
    const blocked=new Promise(resolve=>resumePDF=resolve);
    pdfRequested=new Promise(resolve=>markRequested=resolve);
    page.on('request',r=>{if(r.url().includes('/api/mineru-base/pdf-map?'))mapReads++;});
    await page.route('**/api/mineru-base/pdf-map?**',r=>r.abort(),{times:1});
    await page.route('**/api/mineru-base/pdf?**',async route=>{
      markRequested();await blocked;await route.continue();
    },{times:1});
   }
   await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#workspace #editor')?.v2SourcePort?.getState().loaded,null,{timeout:40000});
   if(!await page.locator('#workspace').isVisible()){
    await page.locator('#settings-workspace .ocr-source-file-select').evaluate(el=>{el.value='sql:logical_block';el.dispatchEvent(new Event('change',{bubbles:true}));});
   }
   if(pdfRegression)await Promise.race([pdfRequested,page.waitForTimeout(30000).then(()=>{throw Error('PDF 请求未到达');})]);
   const check=await openMode(page);
   if(pdfRegression){
    resumePDF();
    await page.waitForFunction(()=>document.querySelector('#workspace .ocr-preview-pdf-host')?.v2PDFPort?.getV1Preview()?.getPageCount()>0,null,{timeout:30000});
    assert.equal(await page.locator('#workspace').isVisible(),false);
    await page.waitForTimeout(200);
   }
   assert.equal(await check.isChecked(),await page.locator('#workspace #editor').evaluate(el=>!el.v2SourcePort.getState().readOnly));
   await backToBook(page);
   if(pdfRegression){
    const sel='#workspace .ocr-preview-pdf-host';
    try{await page.waitForFunction(sel=>document.querySelector(sel)?.v2PDFPort?.getState().loaded,sel,{timeout:30000});}
    catch(error){console.log('WP09C2P_DIAG',name,host,await page.evaluate(sel=>({state:document.querySelector(sel)?.v2PDFPort?.getState(),status:document.querySelector('#status')?.textContent}),sel));throw error;}
    const pdf=await page.evaluate(sel=>document.querySelector(sel).v2PDFPort.getState(),sel);
    assert.equal(pdf.pageCount,cfg.pageSizes.length);
    assert.equal(pdf.mappingReady,true,JSON.stringify(pdf));
    assert(mapReads>=2,'first failed map request must be retried');
    console.log('WP09C2P2_FIRST_PAINT_PASS',name,host,exclusive,pdf.pageCount,pdf.mappedCount,mapReads);
   }
   return page;
  };
  if(process.env.WP09D2R==='1'){
   const first=await boot('127.0.0.1','auto'),second=await boot('localhost','auto');
   const current=page=>page.locator('#workspace #editor').evaluate(el=>({state:el.v2SourcePort.getState(),text:el.v2SourcePort.getMarkdown()}));
   const held=(page,value)=>page.waitForFunction(value=>document.querySelector('#workspace #editor')?.v2SourcePort?.getState().readOnly===!value,value,{timeout:30000});
   const intent=page=>page.locator('#workspace #editor .cm-content').click({position:{x:20,y:12}});
   const type=(page,prefix)=>page.locator('#workspace #editor').evaluate((el,prefix)=>el.v2SourcePort.getEditorView().dispatch({changes:{from:0,insert:prefix},userEvent:'input.type'}),prefix);
   const saved=(page,text)=>page.waitForFunction(text=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===text&&!p.getState().dirty;},text,{timeout:30000});
   const base=(await current(first)).text;
   assert.equal((await current(first)).state.readOnly,true);assert.equal((await current(second)).state.readOnly,true);
   await intent(first);await held(first,true);assert.equal((await current(second)).state.readOnly,true);
   const blockRoute='**/api/mineru-base/md-commit';
   let unblock,started;const blocked=new Promise(resolve=>unblock=resolve),startedWrite=new Promise(resolve=>started=resolve);
   await first.route(blockRoute,async route=>{started();await blocked;await route.continue();});
   await type(first,'AUTO-A ');await startedWrite;
   await intent(second);await second.waitForTimeout(6500);
   assert.equal((await current(second)).state.readOnly,true);assert.equal((await current(first)).state.dirty,true);
   assert.equal((await current(second)).text,base);
   unblock();await first.unroute(blockRoute);await saved(first,'AUTO-A '+base);
   await held(second,true);await held(first,false);assert.equal((await current(second)).text,'AUTO-A '+base);
   await type(second,'AUTO-B ');await saved(second,'AUTO-B AUTO-A '+base);
   await held(second,false);
   await intent(first);await held(first,true);assert.equal((await current(first)).text,'AUTO-B AUTO-A '+base);
   await held(first,false);assert.equal((await current(first)).state.dirty,false);
   await first.close();await second.close();
   console.log('WP09D2R_AUTO_HANDOFF_PASS',name,'no startup leases; delayed save blocks takeover; automatic retry/release; alternating domains with latest text');
  }
  const reader=await boot('localhost',false);
  assert.equal(await reader.locator('#workspace #editor').evaluate(el=>el.v2SourcePort.getState().readOnly),true);
  const a=await boot('127.0.0.1'),b=await boot('localhost');
  await reader.close();
  const state=p=>p.locator('#workspace #editor').evaluate(el=>({state:el.v2SourcePort.getState(),text:el.v2SourcePort.getMarkdown(),readOnly:el.v2SourcePort.getEditorView().state.readOnly}));
  const edit=(p,text)=>p.locator('#workspace #editor').evaluate((el,text)=>el.v2SourcePort.getEditorView().dispatch({changes:{from:0,insert:text},userEvent:'input.type'}),text);
  assert.equal((await state(a)).readOnly,false);assert.equal((await state(b)).readOnly,true);
  if(process.env.WP09D1==='1'){
   const initial=(await state(a)).text;
   const probe=r=>r.url().includes('/api/mineru-base/revision?')&&r.ok();
   let reads=0;const count=r=>{if(r.url().includes('/api/mineru-base/markdown?'))reads++;};
   b.on('request',count);
   const same=b.waitForResponse(probe);
   await b.evaluate(()=>window.dispatchEvent(new Event('focus')));await same;
   await b.waitForTimeout(300);assert.equal(reads,0,'unchanged revision must not fetch Markdown');
   if(pdfRegression)await b.evaluate(()=>window.__syncPDF=document.querySelector('#workspace .ocr-preview-pdf-host').v2PDFPort.getV1Preview());
   const route='**/api/mineru-base/revision?**';
   await b.route(route,r=>r.abort());
   await edit(a,'SYNC ');const first='SYNC '+initial;
   await a.waitForFunction(t=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===t&&!p.getState().dirty;},first,{timeout:30000});
   const failed=b.waitForEvent('requestfailed',{predicate:r=>r.url().includes('/api/mineru-base/revision?')});
   await b.evaluate(()=>window.dispatchEvent(new Event('focus')));await failed;
   assert.equal((await state(b)).text,initial);assert.equal(reads,0);
   await b.unroute(route);
   await b.evaluate(()=>window.dispatchEvent(new Event('online')));
   await b.waitForFunction(t=>document.querySelector('#workspace #editor').v2SourcePort.getMarkdown()===t,first,{timeout:20000});
   assert.equal((await state(b)).readOnly,true);
   if(pdfRegression)assert.equal(await b.evaluate(()=>document.querySelector('#workspace .ocr-preview-pdf-host').v2PDFPort.getV1Preview()===window.__syncPDF),true);
   await edit(a,'POLL ');const second='POLL '+first;
   await a.waitForFunction(t=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===t&&!p.getState().dirty;},second,{timeout:30000});
   // No focus or reload: foreground version polling must catch the commit.
   await b.waitForFunction(t=>document.querySelector('#workspace #editor').v2SourcePort.getMarkdown()===t,second,{timeout:20000});
   assert.equal((await state(b)).state.dirty,false);assert.equal((await state(b)).readOnly,true);
   assert(reads>=2);b.off('request',count);
   console.log('WP09D1_SYNC_PASS',name,'unchanged probe no Markdown; failed probe preserved local; online and periodic remote sync; no PDF replacement');
  }
  const original=(await state(a)).text;assert.equal((await state(b)).text,original);
  await edit(b,'BLOCKED ');assert.equal((await state(b)).text,original);
  // Settings reentry still verifies directory access but never reloads
  // the complete SQL projection, even while the media/PDF panes are active.
  let reentryReads=0;
  const countReads=r=>{if(/\/api\/mineru-base\/(state|markdown)\?/.test(r.url()))reentryReads++;};
  b.on('request',countReads);
  const probe=b.waitForResponse(r=>r.url().includes('/workspace-io/probe')&&r.ok());
  const refused=await openMode(b);await probe;await b.waitForTimeout(500);
  assert.equal(reentryReads,0,'settings reentry must not request SQL state or Markdown');
  assert.equal(await refused.isEnabled(),true);
  await refused.click();
  await b.waitForFunction(()=>!document.querySelector('#v2-edit-right').disabled);
  assert.equal(await refused.isChecked(),false);
  assert.match(await b.locator('.v2-directory-edit-mode .ocr-settings-description').innerText(),/另一会话正在独占此 SQL/);
  b.off('request',countReads);
  await backToBook(b);
  assert.equal((await state(b)).readOnly,true);
  await edit(a,'WP09B saved ');
  const updated='WP09B saved '+original;
  await a.waitForFunction(text=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===text&&!p.getState().dirty;},updated,{timeout:30000});
  await clickRight(a);
  await a.waitForFunction(()=>document.querySelector('#v2-edit-right').dataset.editable==='false');
  // Hold the AG read open after successful acquisition. The checkbox
  // must settle independently of this potentially slow full-table response.
  let pdfBefore;
  const pdfHost='#workspace .ocr-preview-pdf-host';
  if(pdfRegression){
   const pageInput=b.locator('#workspace .lab-ocr-pdf-page');
   // Settle asynchronous PDF.js zoom relayout before selecting the page.
   const oldScale=await b.evaluate(sel=>document.querySelector(sel).v2PDFPort.getState().scale,pdfHost);
   await b.locator('#workspace .lab-ocr-pdf-scale').selectOption('100');
   await b.waitForFunction(({sel,oldScale})=>Math.abs(document.querySelector(sel).v2PDFPort.getState().scale-oldScale)>.1,{sel:pdfHost,oldScale});
   await b.waitForTimeout(1000);
   await pageInput.fill('2');await pageInput.dispatchEvent('change');
   await b.waitForFunction(sel=>document.querySelector(sel)?.v2PDFPort?.getState().currentPage===2,pdfHost);
   await b.waitForTimeout(1500);
   pdfBefore=await b.evaluate(sel=>{
     const port=document.querySelector(sel).v2PDFPort;
     window.__leasePDF=port.getV1Preview();
     return {...port.getState(),zoom:document.querySelector('#workspace .lab-ocr-pdf-scale').value};
   },pdfHost);
   assert.equal(pdfBefore.loaded,true);assert.equal(pdfBefore.mappingReady,true);
  }
  const acquireBox=await openMode(b);
  let unblock,started;
  const blocked=new Promise(resolve=>{unblock=resolve;});
  const startedRead=new Promise(resolve=>{started=resolve;});
  const stateRoute='**/api/mineru-base/state?**';
  await b.route(stateRoute,async route=>{started();await blocked;await route.continue();});
  try{
    await acquireBox.click();
    await startedRead;
    await b.waitForFunction(()=>document.querySelector('#v2-edit-right').checked&&!document.querySelector('#v2-edit-right').disabled,null,{timeout:10000});
    assert.match(await b.locator('.v2-directory-edit-mode .ocr-settings-description').innerText(),/已取得独占编辑权/);
    assert.equal((await state(b)).text,updated);
  }finally{unblock();await b.unroute(stateRoute);}
  await backToBook(b);
  await b.waitForFunction(()=>document.querySelector('#v2-edit-right').dataset.editable==='true',null,{timeout:30000});
  if(pdfRegression){
   const pdfAfter=await b.evaluate(sel=>{
    const port=document.querySelector(sel).v2PDFPort;
    return {...port.getState(),same:port.getV1Preview()===window.__leasePDF,zoom:document.querySelector('#workspace .lab-ocr-pdf-scale')?.value};
   },pdfHost);
   assert.equal(pdfAfter.same,true,'same PDF.js instance after SQL refresh');
   assert.equal(pdfAfter.loaded,true);assert.equal(pdfAfter.mappingReady,true);
   assert.equal(pdfAfter.currentPage,pdfBefore.currentPage);
   assert.equal(pdfAfter.zoom,pdfBefore.zoom);assert.equal(pdfAfter.mappedCount,pdfBefore.mappedCount);
   console.log('WP09C2R2_PDF_HANDOFF_PASS',name,'same PDF instance, page '+pdfAfter.currentPage+', zoom '+pdfAfter.zoom+', '+pdfAfter.mappedCount+' covers; updated SQL');
  }
  console.log('WP09C1_CONTROL_PASS',name,'no SQL reload on settings reentry; busy reason persists; slow AG read does not lock checkbox');
  assert.equal((await state(b)).text,updated);assert.equal((await state(a)).readOnly,true);
  await edit(a,'BLOCKED AGAIN ');assert.equal((await state(a)).text,updated);
  await edit(b,'SECOND ');
  await b.waitForFunction(text=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===text&&!p.getState().dirty;},'SECOND '+updated,{timeout:30000});
  if(pdfRegression){
   const history=(await state(b)).state.undo;
   assert(history>0);
   await clickRight(b);await clickRight(b);
   assert.equal((await state(b)).state.undo,history,'unchanged SQL retains CM6 history');
   assert.equal((await state(b)).text,'SECOND '+updated);
   console.log('WP09C2R2_NOOP_HISTORY_PASS',name);
  }
  console.log('WP09C_B2_BROWSER_PASS',name,'two hostnames; read-only transaction rejection; persisted text; release and reload');
  if(process.env.WP09B3==='1'){
   const waitHeld=(page,value)=>page.waitForFunction(value=>document.querySelector('#v2-edit-right').dataset.editable===String(value)&&!document.querySelector('#v2-edit-right').disabled,value,{timeout:20000});
   const waitSaved=(page,text)=>page.waitForFunction(text=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===text&&!p.getState().dirty;},text,{timeout:30000});
   // One click before debounce: freeze, flush, then release.
   await openMode(b);
   await b.evaluate(()=>{const p=document.querySelector('#workspace #editor').v2SourcePort; p.getEditorView().dispatch({changes:{from:0,insert:'HANDOFF '},userEvent:'input.type'});document.querySelector('#v2-edit-right').click();});
   const handed='HANDOFF SECOND '+updated;
   await waitHeld(b,false);await waitSaved(b,handed);await backToBook(b);
   await clickRight(a);await waitHeld(a,true);assert.equal((await state(a)).text,handed);
   // Simulate actual invalidated token on the test server, not a fake UI response.
   async function loseWithDraft(page,prefix){
     const renew=page.waitForRequest(r=>r.url().endsWith('/edit-renew'));
     const reply=page.waitForResponse(r=>r.url().endsWith('/edit-renew'));
     await page.evaluate(()=>window.dispatchEvent(new Event('online')));
     const h=(await renew).headers();assert.equal((await reply).status(),200);
     const base=new URL(page.url()).origin;
     const released=await page.request.post(base+'/labs/lab-ocr-v2/api/mineru-base/edit-release',{
       headers:{Origin:base,'X-OCR2MD-Edit-Session':h['x-ocr2md-edit-session'],'X-OCR2MD-Edit-Token':h['x-ocr2md-edit-token']},
       data:{workspace:cfg.folder}
     });
     assert.equal(released.status(),200);
     // Queue a real draft before discovering the invalidation; no valid writer remains.
     const before=(await state(page)).text;
     await edit(page,prefix);
     await page.evaluate(()=>window.dispatchEvent(new Event('online')));
     await waitHeld(page,false);
     const draft=prefix+before;
     assert.equal((await state(page)).text,draft);assert.equal((await state(page)).state.dirty,true);
     assert.equal((await state(page)).readOnly,true);await openMode(page);assert(await page.locator('#v2-edit-recovery').isVisible());await backToBook(page);
     return draft;
   }
   const draft=await loseWithDraft(a,'RECOVER ');
   const history=(await state(a)).state.undo;
   await clickRight(a);await waitHeld(a,true);await waitSaved(a,draft);
   assert.equal((await state(a)).state.undo,history);
   // Competing writer actually saves while original draft is frozen.
   const conflict=await loseWithDraft(a,'LOCAL ');
   await clickRight(b);await waitHeld(b,true);assert.equal((await state(b)).text,draft);
   await edit(b,'REMOTE ');const remote='REMOTE '+draft;await waitSaved(b,remote);
   if(process.env.WP09D1==='1'){
    await a.evaluate(()=>window.dispatchEvent(new Event('online')));
    await a.waitForTimeout(5500);
    assert.equal((await state(a)).text,conflict);assert.equal((await state(a)).state.dirty,true);
    console.log('WP09D1_DIRTY_GUARD_PASS',name);
   }
   await clickRight(b);await waitHeld(b,false);
   await clickRight(a);
   await a.waitForFunction(()=>document.querySelector('#v2-edit-right').dataset.editable==='false'&&!document.querySelector('#v2-edit-right').disabled,null,{timeout:20000});
   assert.equal((await state(a)).text,conflict);assert.equal((await state(a)).state.dirty,true);
   // Recovery export is explicit and contains exactly the frozen draft and baseline.
   await openMode(a);
   const dl=a.waitForEvent('download');
   await a.locator('#v2-edit-recovery').click();
   const download=await dl;
   const {readFile}=await import('node:fs/promises');
   const saved=JSON.parse(await readFile(await download.path(),'utf8'));
   assert.equal(saved.markdown,conflict);assert.equal(saved.workspace,cfg.folder);
   assert.equal(saved.schema,'ocr2md-v2-edit-recovery/v1');assert(Array.isArray(saved.acknowledgedText));assert(!('token' in saved));
   await backToBook(a);
   await clickRight(b);await waitHeld(b,true);assert.equal((await state(b)).text,remote);
   console.log('WP09C_B3_BROWSER_PASS',name,'dirty release; revoked token recovery; competing write preserved; export');
   if(process.env.WP09B4==='1'){
    // Native search panel, not a separate editor or SQL replacement path.
    await a.locator('#v2-source-search').click();
    const roPanel=a.locator('#workspace #editor .cm-search');
    assert(await roPanel.isVisible());assert.equal(await roPanel.locator('input[name=replace]').count(),0);
    await a.locator('#v2-source-search').click();
    await b.locator('#v2-source-search').click();
    const panel=b.locator('#workspace #editor .cm-search');
    const q=panel.locator('input[name=search]'),r=panel.locator('input[name=replace]');
    await q.fill('REMOTE ');await q.dispatchEvent('change');await r.fill('ACK ');await r.dispatchEvent('change');
    // Forward to real SQLite; drop acknowledgement only after success.
    let forwarded=false;let done;
    const forwardedPromise=new Promise(resolve=>{done=resolve;});
    await b.route('**/api/mineru-base/md-commit',async route=>{
      const result=await route.fetch();assert.equal(result.status(),200);forwarded=true;
      await route.abort();done();
    },{times:1});
    await panel.locator('button[name=replaceAll]').click();
    await forwardedPromise;assert(forwarded);
    await b.waitForFunction(()=>document.body.innerText.includes('SQL 写回失败'),null,{timeout:20000});
    const ack=remote.replaceAll('REMOTE ','ACK ');
    assert.equal((await state(b)).text,ack);assert.equal((await state(b)).state.dirty,true);
    await b.locator('#v2-source-search').click();
    await clickRight(b);await waitHeld(b,false);await waitSaved(b,ack);
    const c=await boot('127.0.0.1');await waitHeld(c,true);assert.equal((await state(c)).text,ack);
    await clickRight(c);await waitHeld(c,false);
    assert.equal((await state(a)).text,conflict);assert.equal((await state(a)).state.dirty,true);
    console.log('WP09C_B4_BROWSER_PASS',name,'native readonly search; real replace; lost commit response reconciled without duplicate write');
   }

  }

 }finally{await browser?.close();lines.close();proc.kill();}
}
