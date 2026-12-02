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
   await page.locator('.v2-directory-edit-mode').waitFor({state:'visible'});
   assert.equal(await page.locator('#v2-edit-right').count(),0);
   assert.equal(await page.getByRole('checkbox',{name:'以独占形式打开 SQL'}).count(),0);
  };
  const backToBook=async page=>{
   if(await page.locator('#settings-workspace').isVisible()){
    await page.locator('#settings-workspace .ocr-source-file-select').evaluate(el=>{el.value='sql:logical_block';el.dispatchEvent(new Event('change',{bubbles:true}));});
   }
   await page.locator('#workspace').waitFor({state:'visible'});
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
   await openMode(page);
   if(pdfRegression){
    resumePDF();
    await page.waitForFunction(()=>document.querySelector('#workspace .ocr-preview-pdf-host')?.v2PDFPort?.getV1Preview()?.getPageCount()>0,null,{timeout:30000});
    assert.equal(await page.locator('#workspace').isVisible(),false);
    await page.waitForTimeout(200);
   }
   assert.equal(await page.locator('#workspace #editor').evaluate(el=>el.v2SourcePort.getState().readOnly),true,'old preferences cannot acquire startup lease');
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
  const a=await boot('127.0.0.1',true),b=await boot('localhost',false);
  const state=p=>p.locator('#workspace #editor').evaluate(el=>({state:el.v2SourcePort.getState(),text:el.v2SourcePort.getMarkdown(),readOnly:el.v2SourcePort.getEditorView().state.readOnly}));
  const held=(page,value)=>page.waitForFunction(value=>document.querySelector('#workspace #editor')?.v2SourcePort?.getState().readOnly===!value,value,{timeout:30000});
  const intent=page=>page.locator('#workspace #editor .cm-content').click({position:{x:20,y:12}});
  const take=async page=>{await intent(page);await held(page,true);};
  const give=async page=>{await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await held(page,false);};
  const edit=(page,prefix)=>page.locator('#workspace #editor').evaluate((el,prefix)=>el.v2SourcePort.getEditorView().dispatch({changes:{from:0,insert:prefix},userEvent:'input.type'}),prefix);
  const saved=(page,text)=>page.waitForFunction(text=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===text&&!p.getState().dirty;},text,{timeout:30000});
  const pdfHost='#workspace .ocr-preview-pdf-host';
  const base=(await state(a)).text;
  assert.equal((await state(b)).text,base);
  // A directory settings round trip may verify the directory, never replace
  // the current SQL snapshot. Both obsolete preference values are ignored.
  let reads=0;const count=r=>{if(/\/api\/mineru-base\/(state|markdown)\?/.test(r.url()))reads++;};
  b.on('request',count);
  const probe=b.waitForResponse(r=>r.url().includes('/workspace-io/probe')&&r.ok());
  await openMode(b);await probe;await b.waitForTimeout(300);assert.equal(reads,0);b.off('request',count);
  await backToBook(b);
  console.log('WP09D3A_NO_CHECKBOX_PASS',name,'both stale preferences ignored; no startup write right; settings roundtrip');
  const initialProbe=b.waitForResponse(r=>r.url().includes('/api/mineru-base/revision?')&&r.ok());
  let markdownReads=0;const countMarkdown=r=>{if(r.url().includes('/api/mineru-base/markdown?'))markdownReads++;};
  b.on('request',countMarkdown);
  await b.evaluate(()=>window.dispatchEvent(new Event('focus')));await initialProbe;
  await b.waitForTimeout(300);assert.equal(markdownReads,0);
  if(pdfRegression){
   await b.evaluate(sel=>window.__pdfInstance=document.querySelector(sel).v2PDFPort.getV1Preview(),pdfHost);
  }
  const revisionRoute='**/api/mineru-base/revision?**';
  await b.route(revisionRoute,r=>r.abort());
  await take(a);await edit(a,'SYNC ');const first='SYNC '+base;await saved(a,first);
  const failed=b.waitForEvent('requestfailed',{predicate:r=>r.url().includes('/api/mineru-base/revision?')});
  await b.evaluate(()=>window.dispatchEvent(new Event('focus')));await failed;
  assert.equal((await state(b)).text,base);assert.equal(markdownReads,0);
  await b.unroute(revisionRoute);await b.evaluate(()=>window.dispatchEvent(new Event('online')));
  await b.waitForFunction(t=>document.querySelector('#workspace #editor').v2SourcePort.getMarkdown()===t,first,{timeout:20000});
  await take(a);await edit(a,'POLL ');const second='POLL '+first;await saved(a,second);
  await b.waitForFunction(t=>document.querySelector('#workspace #editor').v2SourcePort.getMarkdown()===t,second,{timeout:20000});
  assert((await state(b)).readOnly);assert(markdownReads>=2);b.off('request',countMarkdown);
  if(pdfRegression)assert(await b.evaluate(sel=>document.querySelector(sel).v2PDFPort.getV1Preview()===window.__pdfInstance,pdfHost));
  console.log('WP09D1_SYNC_PASS',name,'unchanged probe; network failure and recovery; foreground poll; PDF retained');
  // Establish non-default PDF state before acquisition, and compare actual
  // instance and geometry after competing writer saves.
  let pdfBefore;
  if(pdfRegression){
   const oldScale=await b.evaluate(sel=>document.querySelector(sel).v2PDFPort.getState().scale,pdfHost);
   await b.locator('#workspace .lab-ocr-pdf-scale').selectOption('100');
   await b.waitForFunction(({sel,oldScale})=>Math.abs(document.querySelector(sel).v2PDFPort.getState().scale-oldScale)>.1,{sel:pdfHost,oldScale});
   await b.waitForTimeout(1000);
   const pageInput=b.locator('#workspace .lab-ocr-pdf-page');
   await pageInput.fill('2');await pageInput.dispatchEvent('change');
   await b.waitForFunction(sel=>document.querySelector(sel)?.v2PDFPort?.getState().currentPage===2,pdfHost);
   await b.waitForTimeout(1500);
   pdfBefore=await b.evaluate(sel=>({...document.querySelector(sel).v2PDFPort.getState(),zoom:document.querySelector('#workspace .lab-ocr-pdf-scale').value}),pdfHost);
  }
  await take(a);
  const blockRoute='**/api/mineru-base/md-commit';
  let unblock,started;const blocked=new Promise(resolve=>unblock=resolve),startedWrite=new Promise(resolve=>started=resolve);
  await a.route(blockRoute,async route=>{started();await blocked;await route.continue();},{times:1});
  await edit(a,'HANDOFF ');const handed='HANDOFF '+second;await startedWrite;
  await intent(b);await b.waitForTimeout(6500);
  assert((await state(a)).state.dirty);assert((await state(b)).readOnly);assert.equal((await state(b)).text,second);
  // The CM6 click above legitimately changes the PDF focus (before any
  // commit). Set the non-default page *after* that click while A's save
  // is still blocked, so only the actual handoff is under test.
  if(pdfRegression){
   const pageInput=b.locator('#workspace .lab-ocr-pdf-page');
   await pageInput.fill('2');await pageInput.dispatchEvent('change');
   await b.waitForFunction(sel=>document.querySelector(sel)?.v2PDFPort?.getState().currentPage===2,pdfHost);
   await b.waitForTimeout(1500);
   const beforeHandoff=await b.evaluate(sel=>document.querySelector(sel).v2PDFPort.getState(),pdfHost);
   assert.equal(beforeHandoff.currentPage,2);
   assert((await state(a)).state.dirty);assert((await state(b)).readOnly);
  }
  unblock();await saved(a,handed);await held(b,true);await held(a,false);
  assert.equal((await state(b)).text,handed);
  if(pdfRegression){
   const after=await b.evaluate(sel=>({...document.querySelector(sel).v2PDFPort.getState(),same:document.querySelector(sel).v2PDFPort.getV1Preview()===window.__pdfInstance,zoom:document.querySelector('#workspace .lab-ocr-pdf-scale').value}),pdfHost);
   assert(after.same&&after.loaded&&after.mappingReady);assert.equal(after.currentPage,pdfBefore.currentPage);assert.equal(after.zoom,pdfBefore.zoom);assert.equal(after.mappedCount,pdfBefore.mappedCount);
  }
  await edit(b,'SECOND ');const latest='SECOND '+handed;await saved(b,latest);
  const history=(await state(b)).state.undo;assert(history>0);await give(b);await take(b);
  assert.equal((await state(b)).state.undo,history);assert.equal((await state(b)).text,latest);
  console.log('WP09D3A_HANDOFF_PASS',name,'delayed write blocks takeover; latest snapshot; PDF and unchanged history retained');
  await give(b);await take(a);assert.equal((await state(a)).text,latest);
  async function loseWithDraft(page,prefix){
    await take(page);
    const renew=page.waitForRequest(r=>r.url().endsWith('/edit-renew')),reply=page.waitForResponse(r=>r.url().endsWith('/edit-renew'));
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    const h=(await renew).headers();assert.equal((await reply).status(),200);
    const origin=new URL(page.url()).origin;
    const released=await page.request.post(origin+'/labs/lab-ocr-v2/api/mineru-base/edit-release',{
      headers:{Origin:origin,'X-OCR2MD-Edit-Session':h['x-ocr2md-edit-session'],'X-OCR2MD-Edit-Token':h['x-ocr2md-edit-token']},data:{workspace:cfg.folder}});
    assert.equal(released.status(),200);
    const before=(await state(page)).text;
    await edit(page,prefix);await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await held(page,false);const draft=prefix+before;
    assert.equal((await state(page)).text,draft);assert((await state(page)).state.dirty);
    return draft;
  }
  const draft=await loseWithDraft(a,'RECOVER ');
  const undo=(await state(a)).state.undo;
  await take(a);await saved(a,draft);assert.equal((await state(a)).state.undo,undo);
  const conflict=await loseWithDraft(a,'LOCAL ');
  await take(b);assert.equal((await state(b)).text,draft);
  await edit(b,'REMOTE ');const remote='REMOTE '+draft;await saved(b,remote);await give(b);
  // The acquire/release roundtrip must really run before checking that a
  // divergent local draft is kept and a remote commit remains authoritative.
  const conflictRelease=a.waitForResponse(r=>r.url().endsWith('/edit-release')&&r.ok());
  await intent(a);await conflictRelease;await held(a,false);
  assert.equal((await state(a)).text,conflict);assert((await state(a)).state.dirty);
  await openMode(a);assert(await a.locator('#v2-edit-recovery').isVisible());
  const dl=a.waitForEvent('download');await a.locator('#v2-edit-recovery').click();
  const {readFile}=await import('node:fs/promises');
  const backup=JSON.parse(await readFile(await (await dl).path(),'utf8'));
  assert.equal(backup.markdown,conflict);assert.equal(backup.workspace,cfg.folder);
  assert(Array.isArray(backup.acknowledgedText));assert(!('token' in backup));
  await backToBook(a);await take(b);assert.equal((await state(b)).text,remote);
  console.log('WP09D3A_DRAFT_PASS',name,'revoked lease recovery; divergent draft never overwritten; backup export');
  await b.locator('#v2-source-search').click();
  const panel=b.locator('#workspace #editor .cm-search');
  const q=panel.locator('input[name=search]'),r=panel.locator('input[name=replace]');
  await q.fill('REMOTE ');await q.dispatchEvent('change');await r.fill('ACK ');await r.dispatchEvent('change');
  let done;const forwarded=new Promise(resolve=>done=resolve);
  await b.route(blockRoute,async route=>{const result=await route.fetch();assert.equal(result.status(),200);await route.abort();done();},{times:1});
  await panel.locator('button[name=replaceAll]').click();await forwarded;
  await b.waitForFunction(()=>document.body.innerText.includes('SQL 写回失败'),null,{timeout:20000});
  const ack=remote.replaceAll('REMOTE ','ACK ');
  assert.equal((await state(b)).text,ack);
  await give(b);await saved(b,ack);
  const c=await boot('127.0.0.1','auto');assert.equal((await state(c)).text,ack);
  assert.equal((await state(a)).text,conflict);assert((await state(a)).state.dirty);
  console.log('WP09D3A_ACK_PASS',name,'native replace, lost acknowledgement reconciliation, independent fresh reader');
 }finally{await browser?.close();lines.close();proc.kill();}
}
