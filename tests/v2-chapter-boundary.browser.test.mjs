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
  if(!process.env.V2_TEST_MIGRATION)execFileSync('python3',['-c',[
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
  const migration=process.env.V2_TEST_MIGRATION?JSON.parse(execFileSync('python3',['tests/test_v2_chapter_state.py','--inspect',cfg.folder],{encoding:'utf8'})):null;
  const page=await boot('127.0.0.1'),before=await snapshot(page);
  if(migration){
   assert(migration.removed>0);
   await page.waitForFunction(()=>{const p=document.querySelector('#workspace #editor')?.v2SourcePort;return p?.getState().loaded&&!p.getState().dirty&&p.getChapterState().length>0;},null,{timeout:90000});
   const after=JSON.parse(execFileSync('python3',['tests/test_v2_chapter_state.py','--inspect',cfg.folder],{encoding:'utf8'}));
   assert.equal(after.removed,0);assert.equal(after.chapterDigest,migration.chapterDigest);assert.equal(after.sourceDigest,migration.sourceDigest);
   assert.equal(after.states,migration.states);assert.equal(after.chapters,migration.chapters);
   const fresh=await boot('localhost');
   assert.equal((await snapshot(fresh)).text,(await snapshot(page)).text);
   assert.deepEqual(await fresh.locator('#workspace #editor').evaluate(el=>el.v2SourcePort.getChapterState()),await page.locator('#workspace #editor').evaluate(el=>el.v2SourcePort.getChapterState()));
   console.log('WP11E_REAL_BROWSER_MIGRATION_PASS',name,JSON.stringify(migration));
   continue;
  }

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
  // Withhold the real acquire response. A checkbox must modify the
  // same CM6 document and projection synchronously, even with no lease.
  assert.equal(before.state.readOnly,false);
  const acquireRoute='**/api/mineru-base/edit-acquire';
  let grantStarted,unblockGrant;
  const grantWait=new Promise(resolve=>grantStarted=resolve);
  const grantBlock=new Promise(resolve=>unblockGrant=resolve);
  let acquireCount=0,commitCount=0;
  page.on('request',r=>{
   if(r.url().endsWith('/edit-acquire'))acquireCount++;
   if(r.url().endsWith('/md-commit'))commitCount++;
  });
  await page.route(acquireRoute,async route=>{
   grantStarted();await grantBlock;await route.continue();
  },{times:1});
  const expected=before.text;
  const immediately=await second.evaluate(el=>{
   const port=document.querySelector('#workspace #editor').v2SourcePort;
   el.click();
   const r=document.querySelector('#workspace .ocr-outline-grid').v2BaseGridPort.getDisplayedRows().find(r=>r.title==='WP11A Second');
   return {text:port.getMarkdown(),state:port.getState(),independent:r.independent,chapterFile:r.chapterFile};
  });
  assert.equal(immediately.text,expected);
  assert(!immediately.state.readOnly&&immediately.state.dirty);
  assert.equal(immediately.state.undo,1);
  assert.equal(immediately.independent,false);
  assert.equal(immediately.chapterFile,'000-WP11A-First.cmd.chapter.md');
  assert.equal(acquireCount,0);assert.equal(commitCount,0);
  await Promise.race([grantWait,page.waitForTimeout(15000).then(()=>{throw Error('空闲后未请求保存租约');})]);
  assert.equal(commitCount,0);
  // Real toolbar native undo/redo and a second checkbox while acquire is
  // blocked; no intermediate state may be sent to SQL.
  const third=grid.getByRole('checkbox',{name:'WP11A Third 章节',exact:true});
  await third.click();
  let during=await snapshot(page);
  assert(!during.state.readOnly&&during.state.dirty);
  assert.equal(during.state.undo,2);
  assert.deepEqual((await rows(page)).map(r=>r.independent),[true,false,false]);
  await page.locator('#workspace #undo').click();
  assert.equal((await snapshot(page)).text,expected);
  assert.deepEqual((await rows(page)).map(r=>r.independent),[true,false,true]);
  await page.locator('#workspace #undo').click();
  during=await snapshot(page);
  assert.equal(during.text,before.text);assert.equal(during.state.dirty,false);
  assert.deepEqual((await rows(page)).map(r=>r.independent),[true,true,true]);
  await page.locator('#workspace #redo').click();
  during=await snapshot(page);
  assert.equal(during.text,expected);assert(!during.state.readOnly&&during.state.dirty);
  assert.equal(commitCount,0);
  // Verify actual SQLite, not only network observations.
  const sqlText=()=>JSON.parse(execFileSync('python3',['-c',
   'import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]+"/ocr2md.v2.sqlite"); print(json.dumps([r[0] for r in c.execute("select md_block from logical_block order by logical_order,logical_id")]))',
   cfg.folder],{encoding:'utf8'})).join('');
  assert.equal(sqlText(),before.text);
  unblockGrant();
  const saved=async text=>page.waitForFunction(t=>{const s=document.querySelector('#workspace #editor')?.v2SourcePort;return s?.getMarkdown()===t&&!s.getState().dirty;},text,{timeout:30000});
  await saved(expected);
  assert.equal(commitCount,1);assert.equal(sqlText(),expected);
  const sqlState=()=>JSON.parse(execFileSync('python3',['-c',
    'import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]+"/ocr2md.v2.sqlite"); print(json.dumps(c.execute("select chapter_state from logical_block where logical_id=?",(int(sys.argv[2]),)).fetchone()))',
    cfg.folder,String(initial[1].logical_id)],{encoding:'utf8'}))[0];
  assert.equal(sqlState(),'[2]');

  console.log('WP11B_MEMORY_FIRST_PASS',name,'synchronous first click, no initial request, blocked grant, rapid chapter/undo/redo, one idle commit');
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
  // Establish a real competing writer while the reader holds its local
  // chapter draft. Keep the reader on the exact persisted baseline until
  // it attempts a save, then verify whole-document divergence protection.
  await page.waitForFunction(()=>!document.querySelector('#workspace #editor').v2SourcePort.getState().dirty);
  await fresh.route('**/api/mineru-base/revision?**',r=>r.abort());
  const remote=expected.replace('# WP11A First','# WP11A Remote');
  await page.locator('#workspace #editor .cm-content').click({position:{x:20,y:12}});
  await page.locator('#workspace #editor').evaluate(el=>{
    const port=el.v2SourcePort,view=port.getEditorView();
    const offset=port.getMarkdown().indexOf('WP11A First');
    view.dispatch({changes:{from:offset,to:offset+'WP11A First'.length,insert:'WP11A Remote'},userEvent:'input.type'});
  });
  await saved(remote);
  const conflictRelease=fresh.waitForResponse(r=>r.url().endsWith('/edit-release')&&r.ok(),{timeout:30000});
  await fresh.locator('#workspace .ocr-outline-grid .ag-body-horizontal-scroll-viewport').evaluate(el=>{el.scrollLeft=680;});
  const freshThird=fresh.locator('#workspace .ocr-outline-grid').getByRole('checkbox',{name:'WP11A Third 章节',exact:true});
  const conflict=await freshThird.evaluate(el=>{
    const p=document.querySelector('#workspace #editor').v2SourcePort;
    el.click();return {text:p.getMarkdown(),state:p.getState()};
  });
  assert(conflict.state.dirty&&!conflict.state.readOnly);
  assert.equal(conflict.text,expected);
  assert(conflict.text.includes('WP11A First'));

  await conflictRelease;
  assert.equal((await snapshot(fresh)).state.readOnly,false);
  assert.equal((await snapshot(fresh)).text,conflict.text);
  assert((await snapshot(fresh)).state.dirty);
  assert.equal(sqlText(),remote);
  await fresh.waitForTimeout(1200);assert.equal(sqlText(),remote);
  console.log('WP11B_CONFLICT_PASS',name,'remote commit unchanged, local chapter state/history retained, no automatic overwrite');
 }finally{await browser?.close();proc.kill();lines.close();}
}
