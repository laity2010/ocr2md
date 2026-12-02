/** WP10A real V2 browser -> isolated SQLite -> fresh reader, no user data. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium,webkit} from 'playwright';
const raw='1. First source, 8–9. 2. Second source, 1914. 3. Third source, 30.';
const divided='1. First source, 8–9.\n2. Second source, 1914.\n3. Third source, 30.';
const seed='# Chapter\n\n正文$^{1}$，正文$^{2}$，正文$^{3}$。\n\n# 注释\n\n## Chapter\n\n'+raw+'\n\n## Ambiguous\n\n1. See Chapter 2. For details. 2. Another note. 3. Last.\n\n# 参考文献\n\n';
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
   const page=await browser.newPage({viewport:{width:1180,height:850},hasTouch:true,...(name==='ipad-webkit'?{userAgent:'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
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
   await page.locator('#workspace .ocr-ag-module-select').selectOption('note-match');
   return page;
  }
  const snapshot=page=>page.locator('#workspace #editor').evaluate(el=>({text:el.v2SourcePort.getMarkdown(),structure:el.v2SourcePort.getStructureRows(),state:el.v2SourcePort.getState()}));
  const page=await boot('127.0.0.1'),before=await snapshot(page);
  const open=async()=>{
   await page.locator('#workspace .ocr-ag-function-select').click();
   await page.getByRole('menuitem',{name:'拆分连续注文'}).click();
   const dialog=page.locator('.v2-note-split-dialog[open]');
   await dialog.waitFor();
   return dialog;
  };
  let dlg=await open();
  assert.equal(await dlg.locator('input:not(:disabled)').count(),1);
  assert.equal(await dlg.locator('input:disabled').count(),1);
  assert.equal(await dlg.getByRole('button',{name:/确认拆分/}).isDisabled(),true);
  await dlg.getByRole('button',{name:'取消'}).click();
  assert.deepEqual((await snapshot(page)).text,before.text);
  dlg=await open();
  await dlg.getByRole('button',{name:'选择无歧义组'}).click();
  assert.equal(await dlg.locator('input:checked').count(),1);
  await dlg.getByRole('button',{name:/确认拆分/}).click();
  const expected=before.text.replace(raw,divided);
  const saved=async text=>page.waitForFunction(t=>{const s=document.querySelector('#workspace #editor')?.v2SourcePort;return s?.getMarkdown()===t&&!s.getState().dirty;},text,{timeout:30000});
  await saved(expected);
  const after=await snapshot(page);
  assert.deepEqual(after.structure,before.structure);
  assert.equal(after.state.undo,1);
  // Undo/Redo use the same source editor/history and write-back gate.
  await page.locator('#workspace #undo').click();
  await saved(before.text);
  assert.deepEqual((await snapshot(page)).structure,before.structure);
  await page.locator('#workspace #redo').click();
  await saved(expected);
  assert.deepEqual((await snapshot(page)).structure,before.structure);
  const fresh=await boot('localhost');
  assert.equal((await snapshot(fresh)).text,expected);
  assert.deepEqual((await snapshot(fresh)).structure,before.structure);
  console.log('WP10A_BROWSER_PASS',name,'preview/cancel, explicit selection, blocked ambiguity, save, one Undo/Redo, identical PBS, independent reader');
 }finally{await browser?.close();proc.kill();lines.close();}
}
