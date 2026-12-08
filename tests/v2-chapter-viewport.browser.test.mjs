/** WP11C2 title viewport regression -> isolated SQLite -> fresh reader, no user data. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium,webkit} from 'playwright';
const seed='# WP11C First\n\n'+Array.from({length:100},(_,i)=>'## WP11C '+String(i+1).padStart(3,'0')+'\n\n').join('');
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
  const source=page.locator('#workspace #editor');
  const first=grid.locator('.ag-cell[col-id="md_line"]').filter({hasText:'# WP11C First'});
  await first.waitFor({state:'visible'});
  await first.click();
  const caret=()=>source.evaluate(el=>{
    const v=el.v2SourcePort.getEditorView();
    return v.state.doc.lineAt(v.state.selection.main.head).text;
  });
  assert.equal(await caret(),'# WP11C First');
  await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>{el.scrollLeft=680;});
  // Installed AG uses .ag-grid-viewport, confirmed from its actual DOM
  // template and the Main's existing ensureFullyVisible implementation.
  const vertical=grid.locator('.ag-grid-viewport');
  assert.equal(await vertical.count(),1,'actual AG scroll container');
  const capacity=await vertical.evaluate(el=>el.scrollHeight-el.clientHeight);
  assert(capacity>2000,'real long scroll list '+capacity);
  await vertical.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const nearTail=grid.getByRole('checkbox',{name:'WP11C 099 章节',exact:true});
  const tail=grid.getByRole('checkbox',{name:'WP11C 100 章节',exact:true});
  await nearTail.waitFor({state:'visible'});await nearTail.scrollIntoViewIfNeeded();
  await tail.waitFor({state:'visible'});await tail.scrollIntoViewIfNeeded();
  const readScroll=()=>vertical.evaluate(el=>el.scrollTop);
  const top=await readScroll();
  assert(top>2000,'tail really scrolled away from old focus '+top);
  await page.evaluate(()=>{
    const vp=document.querySelector('#workspace .ocr-outline-grid .ag-grid-viewport');
    window.__scrolls=[];window.__focuses=[];
    vp.addEventListener('scroll',()=>window.__scrolls.push(vp.scrollTop));
    document.addEventListener('v2-sync-focus',e=>window.__focuses.push(e.detail));
  });
  await nearTail.click();
  assert(Math.abs(await readScroll()-top)<=35,'first checkbox changed viewport');
  await tail.click();
  assert(Math.abs(await readScroll()-top)<=70,'second checkbox changed viewport');
  await page.waitForFunction(()=>{
    const p=document.querySelector('#workspace #editor').v2SourcePort;
    return !p.getState().dirty&&p.getChapterState().length===2&&!p.getMarkdown().includes('ocr2md:chapter:v1');
  },null,{timeout:30000});
  await page.waitForTimeout(1700);
  const post=await readScroll();
  assert(Math.abs(post-top)<=70,'idle write/lease reread reset viewport '+post+' vs '+top);
  assert.equal(await nearTail.isChecked(),false);assert.equal(await tail.isChecked(),false);
  const obs=await page.evaluate(()=>({scrolls:window.__scrolls,focuses:window.__focuses}));
  assert(obs.scrolls.every(t=>t>2000),'unexpected jump '+JSON.stringify(obs.scrolls));
  assert.equal(obs.focuses.length,0,'false navigation '+JSON.stringify(obs.focuses));
  assert.equal(await caret(),'# WP11C First');
  assert.deepEqual((await snapshot(page)).structure,before.structure);
  assert.equal((await snapshot(page)).text,before.text);
  await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>{el.scrollLeft=0;});
  const actual=grid.locator('.ag-cell[col-id="md_line"]').filter({hasText:'## WP11C 100'});
  await actual.click();
  // AG API rowClicked listeners are asynchronous in the installed version.
  // Assert the actual dispatched navigation and final caret, not the time
  // at which Playwright resolves its pointer click.
  await page.waitForFunction(()=>{
    const v=document.querySelector('#workspace #editor').v2SourcePort.getEditorView();
    return v.state.doc.lineAt(v.state.selection.main.head).text==='## WP11C 100'&&window.__focuses.some(f=>f.origin==='outline');
  },null,{timeout:10000});
  assert.equal(await caret(),'## WP11C 100');
  await source.evaluate(el=>el.v2SourcePort.getEditorView().dispatch({selection:{anchor:0},userEvent:'select.pointer'}));
  await page.waitForFunction(()=>document.querySelector('#workspace .ocr-outline-grid .ag-grid-viewport').scrollTop<100,null,{timeout:10000});
  console.log('WP11C2_VIEWPORT_PASS',name,'tail scroll',top,'after saved',post,'two actual clicks, no false focus, explicit title/source navigation');
 }finally{await browser?.close();proc.kill();lines.close();}
}
