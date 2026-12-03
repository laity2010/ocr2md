/** WP11C title viewport regression -> isolated SQLite -> fresh reader, no user data. */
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
  const first=grid.locator('.ag-cell[col-id="md_line"]').filter({hasText:'# WP11C First'});
  await first.waitFor({state:'visible'});
  // Establish an actual old focus at the beginning, as in the reported
  // problem. A real title-cell click must navigate to its current MD Line.
  await first.click();
  const source=page.locator('#workspace #editor');
  const caret=()=>source.evaluate(el=>{
    const p=el.v2SourcePort,v=p.getEditorView();
    return v.state.doc.lineAt(v.state.selection.main.head).text;
  });
  assert.equal(await caret(),'# WP11C First');
  await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>{el.scrollLeft=680;});
  const vertical=grid.locator('.ag-body-viewport');
  await vertical.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const tail=grid.getByRole('checkbox',{name:'WP11C 100 章节',exact:true});
  await tail.waitFor({state:'visible'});
  // There may be fixture headings after the seeded titles; tail is still
  // a far-away rendered title. Position it in the actual visible area.
  await tail.scrollIntoViewIfNeeded();
  const readScroll=()=>vertical.evaluate(el=>el.scrollTop);
  const beforeTop=await readScroll();
  assert(beforeTop>2000,'long title list must actually be far from the head: '+beforeTop);
  // Register observers for any jump, including asynchronous lease re-read.
  await page.evaluate(()=>{
    const host=document.querySelector('#workspace .ocr-outline-grid');
    const vp=host.querySelector('.ag-body-viewport');
    window.__wp11cScrolls=[];
    vp.addEventListener('scroll',()=>window.__wp11cScrolls.push(vp.scrollTop));
    window.__wp11cFocus=[];
    document.addEventListener('v2-sync-focus',e=>window.__wp11cFocus.push(e.detail));
  });
  const nearTail=grid.getByRole('checkbox',{name:'WP11C 099 章节',exact:true});
  await nearTail.scrollIntoViewIfNeeded();
  const top=await readScroll();
  assert(top>2000);
  // Both real clicks on virtualized rows; second must remain usable.
  await nearTail.click();
  assert(Math.abs(await readScroll()-top)<=35,'checkbox 099 reset viewport');
  await tail.click();
  assert(Math.abs(await readScroll()-top)<=70,'checkbox 100 reset viewport');
  await page.waitForFunction(()=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return !p.getState().dirty&&p.getMarkdown().match(/independent="0"/g)?.length===2;},null,{timeout:30000});
  // The grant path fetches the current SQL state asynchronously.
  await page.waitForTimeout(1700);
  const post=await readScroll();
  assert(Math.abs(post-top)<=70,'idle write/lease reread reset viewport: '+post+' vs '+top);
  assert.equal(await nearTail.isChecked(),false);assert.equal(await tail.isChecked(),false);
  const data=await page.evaluate(()=>({scrolls:window.__wp11cScrolls,focus:window.__wp11cFocus}));
  assert(data.scrolls.every(t=>t>2000),'unexpected jump '+JSON.stringify(data.scrolls));
  assert.equal(data.focus.length,0,'chapter checkbox generated a false navigation '+JSON.stringify(data.focus));
  assert.equal(await caret(),'# WP11C First');
  assert.deepEqual((await snapshot(page)).structure,before.structure);
  // A genuine title-cell click and an explicit source focus remain valid.
  await grid.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>{el.scrollLeft=0;});
  const actual=grid.locator('.ag-cell[col-id="md_line"]').filter({hasText:'## WP11C 100'});
  await actual.click();
  assert.equal(await caret(),'## WP11C 100');
  await source.evaluate(el=>el.v2SourcePort.getEditorView().dispatch({selection:{anchor:0},userEvent:'select.pointer'}));
  await page.waitForFunction(()=>document.querySelector('#workspace .ocr-outline-grid .ag-body-viewport').scrollTop<100,null,{timeout:10000});
  console.log('WP11C_VIEWPORT_PASS',name,'tail scroll',top,'after saved',post,'two real clicks, no false focus, explicit title/source navigation');
 }finally{await browser?.close();proc.kill();lines.close();}
}
