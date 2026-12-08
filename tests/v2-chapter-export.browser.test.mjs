/** WP11D chapter export real browser -> isolated SQLite -> fresh reader, no user data. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium,webkit} from 'playwright';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const remote='https://cdn-mineru.openxlab.org.cn/wp11d.png';
const cached=createHash('sha256').update(remote).digest('hex').slice(0,24)+'.png';
const local='aaaaaaaaaaaaaaaaaaaaaaaa.png',unused='bbbbbbbbbbbbbbbbbbbbbbbb.png';
const seed='前文\n\n# WP11D First\n\n![](<./media/'+local+'>)\n\n## WP11D Second\n\n![]('+remote+')\n\n# WP11D Third\n\n![[media/'+local+'|120]]\n\n';

const settingsKey='ocr2md.lab-ocr-v2-frame.settings.json.v1';
for(const [name,engine] of [['chromium',chromium],['ipad-webkit',webkit]]){
 const proc=spawn('python3',['tests/test_v2_edit_lease_http.py','--serve'],{stdio:['ignore','pipe','inherit']});
 const lines=createInterface({input:proc.stdout});
 let browser;
 try{
  const cfg=await new Promise((resolve,reject)=>{lines.once('line',line=>{try{resolve(JSON.parse(line));}catch(e){reject(e);}});proc.once('exit',code=>reject(Error('fixture exit '+code)));});
  execFileSync('python3',['-c',[
   'import sqlite3,sys',
   'from pathlib import Path',
   'p=Path(sys.argv[1])/"ocr2md.v2.sqlite"',
   'with sqlite3.connect(p) as c:',
   ' r=c.execute("select logical_id,md_block from logical_block order by logical_order,logical_id limit 1").fetchone()',
   ' c.execute("update logical_block set md_block=? where logical_id=?",(sys.argv[2]+r[1],r[0]))',
   ' c.execute("update logical_block set md_block=? where logical_id!=?",("fixture body\\n\\n",r[0]))'
  ].join('\n'),cfg.folder,seed]);
  const media=join(cfg.folder,'media');
  mkdirSync(media);
  // Small PNG fixture; complete cached remote file and unreferenced media.
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+KvuoAAAAASUVORK5CYII=','base64');
  for(const file of [local,cached,unused])writeFileSync(join(media,file),png);
  writeFileSync(join(media,'.download.part'),'partial');
  browser=await engine.launch({headless:true});
  async function boot(host){
   const url='http://'+host+':'+cfg.port+'/labs/lab-ocr-v2/';
   const page=await browser.newPage({viewport:{width:1640,height:850},hasTouch:true,...(name==='ipad-webkit'?{userAgent:'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
   await page.context().addCookies([{name:'fixture',value:'allowed',url}]);
   await page.addInitScript(({key,folder})=>localStorage.setItem(key,JSON.stringify({settings:{
    'globalUi.font.family':{key:'family',category1:'全局 UI',category2:'字体',comment:'Sarasa',value:'Sarasa',range:{kind:'readonly'}},
    'globalUi.font.size':{key:'size',category1:'全局 UI',category2:'字体',comment:'字号',value:16,range:{min:8,max:32,step:1}},
    'workspace.dataDirectory':{key:'dataDirectory',category1:'工作区',category2:'目录',comment:'资料目录绑定',value:folder,range:{kind:'server-directory'}}
   }})),{key:settingsKey,folder:cfg.folder});
   await page.route('https://cdn-mineru.openxlab.org.cn/**',r=>r.abort());
   await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#workspace #editor')?.v2SourcePort?.getState().loaded,null,{timeout:40000});
   if(!await page.locator('#workspace').isVisible()){
    await page.locator('#settings-workspace .ocr-source-file-select').evaluate(el=>{el.value='sql:logical_block';el.dispatchEvent(new Event('change',{bubbles:true}));});
   }
   await page.locator('#workspace').waitFor({state:'visible'});
   await page.locator('#workspace .ocr-ag-module-select').selectOption('title');
   return page;
  }
  const snapshot=page=>page.locator('#workspace #editor').evaluate(el=>({text:el.v2SourcePort.getMarkdown(),structure:el.v2SourcePort.getStructureRows(),state:el.v2SourcePort.getState()}));
  const page=await boot('127.0.0.1'),before=await snapshot(page);


  const grid=page.locator('#workspace .ocr-outline-grid');
  const rows=()=>grid.evaluate(el=>el.v2BaseGridPort.getDisplayedRows().filter(r=>r.title?.startsWith('WP11D ')).map(r=>({title:r.title,chapterFile:r.chapterFile})));
  await page.waitForFunction(()=>document.querySelector('#workspace .ocr-outline-grid')?.v2BaseGridPort?.getDisplayedRows().some(r=>r.title==='WP11D First'));
  await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>{el.scrollLeft=680;});
  const released=page.waitForResponse(r=>r.url().endsWith('/edit-release')&&r.ok(),{timeout:45000});
  await grid.getByRole('checkbox',{name:'WP11D Second 章节',exact:true}).click();
  await page.waitForFunction(()=>{
    const p=document.querySelector('#workspace #editor').v2SourcePort;
    return !p.getState().dirty&&p.getChapterState().length===1&&!p.getMarkdown().includes('ocr2md:chapter:v1');
  },null,{timeout:30000});
  await released;
  const origin='http://localhost:'+cfg.port;
  const api=origin+'/labs/lab-ocr-v2/api/mineru-base/';
  const holder=await browser.newContext();
  const headers={'Origin':origin,'Cookie':'fixture=allowed','X-OCR2MD-Edit-Session':'chapter_export_other_session_1234'};
  const grant=await holder.request.post(api+'edit-acquire',{headers,data:{workspace:cfg.folder}});
  assert.equal(grant.status(),200,await grant.text());
  const token=(await grant.json()).token;
  const leases=[];
  page.on('request',r=>{if(/\/edit-(acquire|renew|release)$/.test(r.url()))leases.push(r.url());});
  const numbering=page.getByRole('textbox',{name:'章节文件起始编号'});
  await numbering.fill('007');await numbering.press('Enter');
  const expected=(await rows()).map(r=>r.chapterFile);
  assert.deepEqual(expected,['007-WP11D-First.cmd.chapter.md','007-WP11D-First.cmd.chapter.md','008-WP11D-Third.cmd.chapter.md']);
  const nav=page.locator('#workspace .ocr-source-file-select');
  await nav.locator('optgroup[label="章节"]').waitFor({state:'attached'});
  const oldValue=await nav.inputValue();
  // Real Tom Select dropdown and group header (same path as SQL).
  await page.locator('#workspace .ocr-navigation-files .ts-control').click();
  const header=page.locator('.ocr-navigation-popup-files:visible .optgroup-header').filter({hasText:/^章节$/});
  await header.click();
  const dialog=page.getByRole('dialog',{name:'章节',exact:true});
  await dialog.waitFor();
  assert.equal(await nav.inputValue(),oldValue);
  assert.equal(await dialog.locator('li').first().textContent(),expected[0]);
  assert.equal(await dialog.locator('li').nth(1).textContent(),expected[2]);
  const stable=await snapshot(page);
  const db=join(cfg.folder,'ocr2md.v2.sqlite');
  const original=readFileSync(db);
  const result=page.waitForResponse(r=>r.url().endsWith('/chapter-export'));
  await dialog.getByRole('button',{name:'导出章节文件',exact:true}).click();
  const response=await result;
  const body=await response.json();
  assert.equal(response.status(),200,JSON.stringify(body));
  assert.equal(response.request().headers()['x-ocr2md-edit-token'],undefined);
  assert.deepEqual(leases,[]);
  const renew=await holder.request.post(api+'edit-renew',{headers:{...headers,'X-OCR2MD-Edit-Token':token},data:{workspace:cfg.folder}});
  assert.equal(renew.status(),200,await renew.text());
  assert.equal((await renew.json()).held,true);
  const release=await holder.request.post(api+'edit-release',{headers:{...headers,'X-OCR2MD-Edit-Token':token},data:{workspace:cfg.folder}});
  assert.equal(release.status(),200);
  await holder.close();
  assert.equal(body.mediaCount,3);
  await dialog.getByText(/已导出 .* 个章节文件，复制 3 个媒体文件/).waitFor();
  const dest=join(cfg.folder,'chapters');
  const first=readFileSync(join(dest,expected[0]),'utf8');
  const last=readFileSync(join(dest,expected[2]),'utf8');
  assert(first.startsWith('前文\n\n# WP11D First'));
  assert(first.includes('## WP11D Second')&&!first.includes('ocr2md:chapter:v1'));
  assert(first.includes('![](<media/'+local+'>)')&&first.includes('![](media/'+cached+')'));
  assert(last.includes('![[media/'+local+'|120]]'));
  for(const file of [local,cached,unused])assert.deepEqual(readFileSync(join(dest,'media',file)),png);
  assert.equal(existsSync(join(dest,'media','.download.part')),false);
  assert.deepEqual(readFileSync(db),original);
  assert.equal((await snapshot(page)).text,stable.text);
  assert.deepEqual((await snapshot(page)).structure,stable.structure);
  await dialog.getByRole('button',{name:'关闭',exact:true}).click();
  // A dialog restores focus to its opener; Tom Select may already be
  // open when the dialog closes. Don't toggle an already-open dropdown.
  await dialog.waitFor({state:'hidden'});
  if(!await nav.evaluate(el=>el.ocrNavigationSelect.tom.isOpen)){
    await page.locator('#workspace .ocr-navigation-files .ts-control').click();
  }
  const item=page.locator('.ocr-navigation-popup-files:visible [data-value="chapter:actions"]');
  try{await item.click({timeout:12000});}catch(error){
    console.error('WP11D_NAV_DIAG',name,await nav.evaluate(el=>({value:el.value,open:el.ocrNavigationSelect.tom.isOpen,options:[...el.options].map(o=>[o.value,o.text]),dropdown:el.ocrNavigationSelect.tom.dropdown.textContent})));throw error;
  }
  await dialog.waitFor();
  assert.equal(await nav.inputValue(),oldValue);
  await dialog.getByRole('button',{name:'关闭',exact:true}).click();
  console.log('WP11D_BROWSER_PASS',name,'native chapter group/action, preview matches title, export, local and cached media, unchanged SQL/CM6/PBS');
 }finally{await browser?.close();proc.kill();lines.close();}
}
