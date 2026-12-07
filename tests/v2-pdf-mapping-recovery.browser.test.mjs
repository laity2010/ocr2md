/** WP08D real book: actual HTTP mapping, PDF-first, retry without reload, explicit focus both ways. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium,webkit} from 'playwright';
import {setTimeout as sleep} from 'node:timers/promises';
import {appendFileSync,truncateSync,statSync,readdirSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
const folder=process.env.V2_REAL_BOOK;
assert(folder,'V2_REAL_BOOK must name a real initialized book (read-only)');
const proc=spawn('python3',['tests/v2-pdf-mapping-real-server.py',folder],{stdio:['ignore','pipe','inherit']});
const lines=createInterface({input:proc.stdout});
try{
const cfg=await new Promise((resolve,reject)=>{lines.once('line',l=>resolve(JSON.parse(l)));proc.once('exit',c=>reject(Error('fixture exit '+c)));});
const url='http://127.0.0.1:'+cfg.port+'/labs/lab-ocr-v2/';
for(const [name,engine] of [['Chromium',chromium],['iPad-WebKit',webkit]].filter(([n])=>!process.env.V2_TEST_BROWSER||n===process.env.V2_TEST_BROWSER)){
 const stats=async()=>await (await fetch(new URL('/fixture-pdf-stats',url))).json();
 const previous=(await stats()).length;
 const browser=await engine.launch({headless:true});
 let release;
 try{
 const page=await browser.newPage({viewport:{width:1032,height:774},hasTouch:true,...(name==='iPad-WebKit'?{userAgent:'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message)});
 await page.context().addCookies([{name:'fixture',value:'allowed',url}]);
 await page.addInitScript(folder=>localStorage.setItem('ocr2md.lab-ocr-v2-frame.settings.json.v1',JSON.stringify({settings:{
 'globalUi.font.family':{key:'family',category1:'全局 UI',category2:'字体',comment:'Sarasa',value:'Sarasa',range:{kind:'readonly'}},
 'globalUi.font.size':{key:'size',category1:'全局 UI',category2:'字体',comment:'字号',value:16,range:{min:8,max:32,step:1}},
 'workspace.dataDirectory':{key:'dataDirectory',category1:'工作区',category2:'目录',comment:'资料目录绑定',value:folder,range:{kind:'server-directory'}}
 }})),cfg.folder);
 await page.route('https://cdn-mineru.openxlab.org.cn/**',r=>r.abort());
 let count=0,started=0,pdfOpens=0,mapping=null;
 const hold=new Promise(r=>release=r);
 page.on('request',r=>{if(new URL(r.url()).pathname.endsWith('/pdf')){assert(!new URL(r.url()).searchParams.has('batch'));if(r.method()==='GET'&&!r.headers()['range'])pdfOpens++;}});
 await page.route('**/api/mineru-base/pdf-map?**',async route=>{
   count++;
   if(name==='iPad-WebKit'&&count===1)return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'WP08D fixture mapping failure'})});
   started=Date.now();
   const res=await route.fetch({timeout:60000});
   assert.equal(res.status(),200);
   mapping=await res.json();
   console.log('REAL_MAP_HTTP',name,mapping.pageCount,mapping.mappedCount,'ms',Date.now()-started);
   await hold;
   await route.fulfill({response:res});
 });
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:40000});
 await page.waitForFunction(()=>document.querySelector('#workspace #editor')?.v2SourcePort?.getState().loaded,null,{timeout:60000});
 if(!await page.locator('#workspace').isVisible()){
  await page.locator('#settings-workspace .ocr-source-file-select').evaluate(el=>{el.value='sql:logical_block';el.dispatchEvent(new Event('change',{bubbles:true}));});
 }
 await page.locator('#workspace').waitFor({state:'visible'});
 const pdf=page.locator('#workspace .ocr-preview-pdf-host'), grid=page.locator('#workspace .ocr-outline-grid'), source=page.locator('#workspace #editor');
 const getPdf=()=>pdf.evaluate(el=>el.v2PDFPort.getState());
 await page.waitForFunction(()=>document.querySelector('#workspace .ocr-preview-pdf-host')?.v2PDFPort?.getState().loaded,null,{timeout:80000});
 assert.equal((await getPdf()).mappingReady,false);
 const headBefore=pdfOpens;assert.equal(headBefore,1);
 if(process.env.V2_EXPECT_OPTIMIZED){
  const rows=(await stats()).slice(previous);
  const head=rows.find(x=>x.method==='HEAD'&&x.query.prepare);
  assert.equal(head?.headers['x-ocr2md-pdf-variant'],'optimized');
  assert.equal(head.headers['x-ocr2md-pdf-cache-status'],name==='Chromium'?'created':'hit');
  const key=head.headers['x-ocr2md-pdf-cache-key'],version=head.headers['x-ocr2md-pdf-version'];
  assert(rows.filter(x=>x.method==='GET').every(x=>x.query.cache?.[0]===key&&x.query.version?.[0]===version));
  const bytes=rows.reduce((n,r)=>n+r.bytes,0);
  console.log('WP08G_FIRST_PAINT',name,JSON.stringify({bytes,prepareMs:head.ms,cacheStatus:head.headers['x-ocr2md-pdf-cache-status'],ranges:rows.filter(r=>r.status===206).length}));
  assert(bytes<8*1024*1024,'first paint exceeded 8MiB: '+bytes);
 }
 await page.locator('#workspace .ocr-ag-module-select').selectOption('title');
 await page.getByRole('checkbox',{name:'全部逻辑块'}).check();
 await grid.locator('.ag-cell[col-id="md_line"]').first().waitFor({state:'visible',timeout:20000});
 await page.evaluate(()=>{window.__wp08dFocus=[];document.addEventListener('v2-sync-focus',e=>window.__wp08dFocus.push(e.detail));});
 const cells=grid.locator('.ag-cell[col-id="md_line"]:visible');
 const visibleCount=await cells.count();assert(visibleCount>0,'visible title cells');
 console.log('TITLE_CELLS',name,visibleCount);
 const target=cells.nth(Math.min(3,visibleCount-1));
 await target.click();
 await page.waitForFunction(()=>window.__wp08dFocus.some(x=>x.origin==='outline'),null,{timeout:10000});
 const focus=await page.evaluate(()=>window.__wp08dFocus.filter(x=>x.origin==='outline').at(-1));
 const id=focus.logicalId;
 const caretId=()=>source.evaluate(el=>{const p=el.v2SourcePort,v=p.getEditorView(),pos=v.state.selection.main.head;return p.getIntervals().find(r=>r.from<=pos&&pos<r.to)?.logicalId;});
 assert.equal(await caretId(),id);
 if(name==='iPad-WebKit'){
  await page.getByRole('button',{name:'仅原文 · 重试映射'}).click();
 }else{
  assert.equal((await getPdf()).mappingPhase,'loading');
 }
 for(let i=0;i<240&&!mapping;i++)await sleep(250);
 assert(mapping,'actual map response missing');
 if(name==='Chromium')await sleep(Math.max(0,16000-(Date.now()-started)));
 release();
 const cover=mapping.covers.find(r=>r.logicalId===id);assert(cover,'selected heading has real geometry');
 const physical=cover.physicalPageIndex+1;
 await page.waitForFunction(({id,physical})=>{const s=document.querySelector('#workspace .ocr-preview-pdf-host')?.v2PDFPort?.getState();return s?.mappingReady&&s.selectedId===id&&s.currentPage===physical;},{id,physical},{timeout:60000});
 await pdf.locator('.page[data-page-number="'+physical+'"] .lab-ocr-pdf-pbs-tag[data-block-id="'+id+'"]').first().waitFor({state:'visible',timeout:30000});
 assert.equal(pdfOpens,headBefore,'mapping recovery must not reopen PDF');
 assert.equal((await getPdf()).mappedCount,mapping.mappedCount);
 // Switch to logical-block view, then actually click a different native PDF label.
 await page.locator('#workspace .ocr-ag-module-select').selectOption('frame');
 const other=await pdf.locator('.page[data-page-number="'+physical+'"] .lab-ocr-pdf-pbs-tag').evaluateAll((els,id)=>els.map(e=>Number(e.dataset.blockId)).find(n=>Number.isSafeInteger(n)&&n!==id),id);
 assert(other,'real page needs another block');
 const otherCover=mapping.covers.find(r=>r.logicalId===other);assert(otherCover);
 await pdf.locator('.page[data-page-number="'+physical+'"] .lab-ocr-pdf-pbs-tag[data-block-id="'+other+'"]').first().click();
 await page.waitForFunction(other=>window.__wp08dFocus.some(x=>x.origin==='pdf'&&x.logicalId===other),other,{timeout:10000});
 await page.waitForFunction(pbs=>[...document.querySelectorAll('#workspace .ocr-outline-grid .ag-row.ag-row-selected [col-id="pbs"]')].some(e=>e.textContent.trim()===pbs),otherCover.pbs,{timeout:15000});
 assert.equal(await caretId(),other);assert.equal((await getPdf()).selectedId,other);
 // A tag or page geometry is not evidence of actual PDF rendering.
 const field=page.locator('.lab-ocr-pdf-page');
 for(const n of [85,375,749,11,300,85]){
  const t=Date.now();
  await field.fill(String(n));await field.press('Enter');await field.blur();
  await page.waitForFunction(n=>{
   const p=document.querySelector('.page[data-page-number="'+n+'"]'),c=p?.querySelector('.canvasWrapper canvas');
   if(!c||c.hidden||!c.width||!c.height||p.classList.contains('loading')||p.classList.contains('loadingIcon'))return false;
   const d=c.getContext('2d')?.getImageData(0,0,c.width,c.height).data;
   if(!d)return false;
   let ink=0;for(let i=0;i<d.length;i+=64)if(d[i+3]&&Math.min(d[i],d[i+1],d[i+2])<220)ink++;
   return ink>20&&document.querySelector('.lab-ocr-pdf-page')?.value===String(n);
  },n,{timeout:45000});
  console.log('WP08E_NATIVE_PAINT',name,n,Date.now()-t);
 }
 assert.equal(pdfOpens,headBefore,'random navigation must not reopen document');
 if(process.env.V2_EXPECT_OPTIMIZED){
  const rows=(await stats()).slice(previous);
  const head=rows.find(x=>x.method==='HEAD'&&x.query.prepare);
  assert(rows.filter(x=>x.method==='GET').every(x=>x.query.cache?.[0]===head.headers['x-ocr2md-pdf-cache-key']&&x.query.version?.[0]===head.headers['x-ocr2md-pdf-version']));
  assert(rows.filter(x=>x.status===206).length>0);
  console.log('WP08G_PINNED_NATIVE_RANGE_PASS',name,rows.filter(x=>x.status===206).length);
 }
 assert.equal(count,name==='iPad-WebKit'?2:1);assert.deepEqual(errors,[]);
 if(process.env.V2_TEST_CONFLICT){
  // Invalidate the current HTTP representation until the next prepare.
  // Original bytes are never modified in this real-book read-only fixture.
  const savedState=await source.evaluate(el=>{window.__wp08hDoc=el.v2SourcePort.getDoc();return el.v2SourcePort.getState();});
  const prior=pdfOpens;let rejected=0,prepared=0,blocked=true;
  await page.route('**/api/mineru-base/pdf?**',async route=>{
   const query=new URL(route.request().url()).searchParams;
   if(query.has('prepare')){prepared++;blocked=false;return route.continue();}
   if(blocked&&query.has('version')){rejected++;return route.fulfill({status:409,body:'PDF optimized cache changed'});}
   return route.continue();
  });
  await page.locator('.lab-ocr-pdf-scale').selectOption('100');
  const target=550;
  await field.fill(String(target));await field.press('Enter');await field.blur();
  await page.waitForFunction(()=>document.querySelector('#workspace .ocr-preview-pdf-host')?.v2PDFPort?.getState().loaded&&document.querySelector('#workspace .ocr-preview-pdf-host')?.v2PDFPort?.getState().currentPage===550&&document.querySelector('.page[data-page-number="550"] .canvasWrapper canvas')?.width>0,null,{timeout:90000});
  assert(rejected>0,'must exercise 409');assert.equal(prepared,1,'exactly one recovery');assert.equal(pdfOpens,prior+1);
  const st=await getPdf();assert(st.mappingReady);assert.equal(st.currentPage,target);
  assert.equal(await page.locator('.lab-ocr-pdf-scale').inputValue(),'100');
  assert.equal(await source.evaluate(el=>el.v2SourcePort.getDoc()===window.__wp08hDoc),true);
  assert.equal((await source.evaluate(el=>el.v2SourcePort.getState())).dirty,savedState.dirty);
  await page.waitForFunction(n=>{
   const p=document.querySelector('.page[data-page-number="'+n+'"]'),c=p?.querySelector('.canvasWrapper canvas');
   if(!c||c.hidden||p.classList.contains('loading')||p.classList.contains('loadingIcon'))return false;
   const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
   let ink=0;for(let i=0;i<d.length;i+=64)if(d[i+3]&&Math.min(d[i],d[i+1],d[i+2])<220)ink++;
   return ink>20;
  },target,{timeout:60000});
  assert(errors.every(message=>/ResponseException|Unexpected server response.*409/.test(message)),JSON.stringify(errors));
  console.log('WP08H_AUTO_RECOVERY_PASS',name,JSON.stringify({target,rejected,prepared,prior,pdfOpens,expectedErrors:errors}));
 }else if(process.env.V2_TEST_CHANGED_SOURCE){
  // Only a purpose-made private fixture may be changed. Real book files
  // are never opened for writing by this regression.
  const fixture=realpathSync(folder);
  assert(fixture.startsWith('/private/tmp/wp08h-changed-')||fixture.startsWith('/tmp/wp08h-changed-'));
  const pdfDir=join(fixture,'pdf'),files=readdirSync(pdfDir).filter(x=>x.endsWith('.pdf'));
  assert.equal(files.length,1);const file=join(pdfDir,files[0]);const size=statSync(file).size;
  const prior=pdfOpens,oldStats=await stats(),oldVersion=oldStats.findLast(x=>x.query.prepare)?.headers['x-ocr2md-pdf-version'];
  await source.evaluate(el=>{window.__wp08hDoc=el.v2SourcePort.getDoc();});
  await page.locator('.lab-ocr-pdf-scale').selectOption('100');
  try{
   appendFileSync(file,'\n% WP08H isolated changed source '+name+'\n');
   const target=550;await field.fill(String(target));await field.press('Enter');await field.blur();
   await page.waitForFunction(()=>{
    const st=document.querySelector('#workspace .ocr-preview-pdf-host')?.v2PDFPort?.getState();
    return st?.loaded&&st.currentPage===550&&!st.mappingReady&&st.mappingPhase==='failed'&&st.mappingReason.includes('原件内容已变化');
   },null,{timeout:100000});
   await page.waitForFunction(()=>{
    const p=document.querySelector('.page[data-page-number="550"]'),c=p?.querySelector('.canvasWrapper canvas');
    if(!c||c.hidden||p.classList.contains('loading')||p.classList.contains('loadingIcon'))return false;
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let ink=0;
    for(let i=0;i<d.length;i+=64)if(d[i+3]&&Math.min(d[i],d[i+1],d[i+2])<220)ink++;
    return ink>20;
   },null,{timeout:60000});
   const next=(await stats()).slice(oldStats.length);
   assert(next.some(r=>r.status===409&&r.query.version?.[0]===oldVersion));
   const prepare=next.filter(r=>r.query.prepare);assert.equal(prepare.length,1);
   assert.notEqual(prepare[0].headers['x-ocr2md-pdf-version'],oldVersion);
   assert.equal(pdfOpens,prior+1);assert.equal((await getPdf()).mappedCount,0);
   assert.equal(await source.evaluate(el=>el.v2SourcePort.getDoc()===window.__wp08hDoc),true);
   assert.equal(await page.locator('.lab-ocr-pdf-scale').inputValue(),'100');
   assert.equal(await page.getByRole('button',{name:'仅原文 · 重试映射'}).count(),0);
   assert(errors.every(message=>/ResponseException|Unexpected server response.*409/.test(message)),JSON.stringify(errors));
   console.log('WP08H_CHANGED_SOURCE_FAIL_CLOSED_PASS',name,JSON.stringify({target,oldVersion,newVersion:prepare[0].headers['x-ocr2md-pdf-version'],expectedErrors:errors}));
  }finally{truncateSync(file,size);}
 }

 console.log('WP08D_REAL_LINK_PASS',name,JSON.stringify({pages:mapping.pageCount,mapped:mapping.mappedCount,physical,id,other,pdfOpens,requests:count}));
 }finally{release?.();await browser.close();}
}
}finally{proc.kill();lines.close();}
