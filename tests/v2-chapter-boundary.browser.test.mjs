/** WP11A real V2 browser -> isolated SQLite -> fresh reader, no user data. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium,webkit} from 'playwright';
const seed='# WP11A First\n\n## WP11A Second\n\n## WP11A Third\n\n';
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
   ' c.execute("update logical_block set md_block=? where logical_id=?",(sys.argv[2]+r[1],r[0]))'
  ].join('\n'),cfg.folder,seed]);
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
  const rows=async p=>p.locator('#workspace .ocr-outline-grid').evaluate(el=>el.v2BaseGridPort.getDisplayedRows().filter(r=>r.title?.startsWith('WP11A ')).map(r=>({title:r.title,independent:r.independent,chapterFile:r.chapterFile,logical_id:r.logical_id,pbs:r.pbs})));
  await page.waitForFunction(()=>document.querySelector('#workspace .ocr-outline-grid')?.v2BaseGridPort?.getDisplayedRows().some(r=>r.title==='WP11A First'));
  const initial=await rows(page);
  assert.deepEqual(initial.map(r=>[r.independent,r.chapterFile]),[[true,'000-WP11A-First.cmd.chapter.md'],[true,'001-WP11A-Second.cmd.chapter.md'],[true,'002-WP11A-Third.cmd.chapter.md']]);
  assert.deepEqual(await grid.evaluate(el=>el.v2BaseGridPort.getColumnState().slice(0,7).map(c=>c.colId)),['md_line','source_line','pbs','title_level','line_type','independent','chapterFile']);
  const showChecks=async()=>{await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>{el.scrollLeft=680;});};
  await showChecks();
  const first=grid.getByRole('checkbox',{name:'WP11A First 章节',exact:true});
  const second=grid.getByRole('checkbox',{name:'WP11A Second 章节',exact:true});
  await first.waitFor({state:'visible'});
  assert.equal(await first.isChecked(),true);assert.equal(await first.isDisabled(),true);
  await second.click();
  const marker='<!-- ocr2md:chapter:v1 id="v2:'+initial[1].logical_id+':1" independent="0" -->';
  const expected=before.text.replace('## WP11A Second',marker+'\n## WP11A Second');
  const saved=async text=>page.waitForFunction(t=>{const s=document.querySelector('#workspace #editor')?.v2SourcePort;return s?.getMarkdown()===t&&!s.getState().dirty;},text,{timeout:30000});
  await saved(expected);
  const after=await snapshot(page);assert.deepEqual(after.structure,before.structure);
  assert.equal(after.state.undo,1);
  assert.deepEqual((await rows(page)).map(r=>[r.independent,r.chapterFile]),[[true,'000-WP11A-First.cmd.chapter.md'],[false,'000-WP11A-First.cmd.chapter.md'],[true,'001-WP11A-Third.cmd.chapter.md']]);
  const numbering=page.getByRole('textbox',{name:'章节文件起始编号'});
  await numbering.fill('007');await numbering.press('Enter');
  assert.deepEqual((await rows(page)).map(r=>r.chapterFile),['007-WP11A-First.cmd.chapter.md','007-WP11A-First.cmd.chapter.md','008-WP11A-Third.cmd.chapter.md']);
  assert.equal((await snapshot(page)).text,expected);
  // Restore default for later checks. File number is a view preference, not an edit.
  await numbering.fill('000');await numbering.press('Enter');
  await page.locator('#workspace #undo').click();await saved(before.text);
  assert.deepEqual((await rows(page)).map(r=>r.independent),[true,true,true]);
  await page.locator('#workspace #redo').click();await saved(expected);
  assert.deepEqual((await rows(page)).map(r=>r.independent),[true,false,true]);
  const fresh=await boot('localhost');
  await fresh.waitForFunction(()=>document.querySelector('#workspace .ocr-outline-grid')?.v2BaseGridPort?.getDisplayedRows().some(r=>r.title==='WP11A First'));
  assert.equal((await snapshot(fresh)).text,expected);
  assert.deepEqual((await snapshot(fresh)).structure,before.structure);
  assert.deepEqual((await rows(fresh)).map(r=>[r.independent,r.chapterFile]),[[true,'000-WP11A-First.cmd.chapter.md'],[false,'000-WP11A-First.cmd.chapter.md'],[true,'001-WP11A-Third.cmd.chapter.md']]);
  console.log('WP11A_BROWSER_PASS',name,'default, fixed first, actual checkbox, assignment, start number, undo/redo, unchanged PBS, fresh reader');
 }finally{await browser?.close();proc.kill();lines.close();}
}
