/** WP09B2 real V2 HTTP + real two-origin CM6, isolated SQLite. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium,webkit} from 'playwright';
for(const [name,engine] of [['chromium',chromium],['ipad-webkit',webkit]]){
 const proc=spawn('python3',['tests/test_v2_edit_lease_http.py','--serve'],{stdio:['ignore','pipe','inherit']});
 const lines=createInterface({input:proc.stdout});
 let browser;
 try{
  const cfg=await new Promise((resolve,reject)=>{lines.once('line',line=>{try{resolve(JSON.parse(line));}catch(e){reject(e);}});proc.once('exit',code=>reject(Error('fixture exit '+code)));});
  browser=await engine.launch({headless:true});
  const boot=async(host)=>{
   const url='http://'+host+':'+cfg.port+'/labs/lab-ocr-v2/';
   const page=await browser.newPage({viewport:{width:1180,height:850},hasTouch:true,...(name==='ipad-webkit'?{userAgent:'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
   await page.context().addCookies([{name:'fixture',value:'allowed',url}]);
   await page.addInitScript(folder=>localStorage.setItem('ocr2md.lab-ocr-v2-frame.settings.json.v1',JSON.stringify({settings:{
    'globalUi.font.family':{key:'family',category1:'全局 UI',category2:'字体',comment:'Sarasa',value:'Sarasa',range:{kind:'readonly'}},
    'globalUi.font.size':{key:'size',category1:'全局 UI',category2:'字体',comment:'字号',value:16,range:{min:8,max:32,step:1}},
    'workspace.dataDirectory':{key:'dataDirectory',category1:'工作区',category2:'目录',comment:'资料目录绑定',value:folder,range:{kind:'server-directory'}}
   }})),cfg.folder);
   await page.route('https://cdn-mineru.openxlab.org.cn/**',r=>r.abort());
   await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#workspace #editor')?.v2SourcePort?.getState().loaded,null,{timeout:40000});
   if(!await page.locator('#workspace').isVisible()){
    await page.locator('#settings-workspace .ocr-source-file-select').evaluate(el=>{el.value='sql:logical_block';el.dispatchEvent(new Event('change',{bubbles:true}));});
   }
   await page.waitForFunction(()=>document.querySelector('#v2-edit-right')?.dataset.editable!==undefined&&!document.querySelector('#v2-edit-right').disabled);
   return page;
  };
  const a=await boot('127.0.0.1'),b=await boot('localhost');
  const state=p=>p.locator('#workspace #editor').evaluate(el=>({state:el.v2SourcePort.getState(),text:el.v2SourcePort.getMarkdown(),readOnly:el.v2SourcePort.getEditorView().state.readOnly}));
  const edit=(p,text)=>p.locator('#workspace #editor').evaluate((el,text)=>el.v2SourcePort.getEditorView().dispatch({changes:{from:0,insert:text},userEvent:'input.type'}),text);
  assert.equal((await state(a)).readOnly,false);assert.equal((await state(b)).readOnly,true);
  const original=(await state(a)).text;assert.equal((await state(b)).text,original);
  await edit(b,'BLOCKED ');assert.equal((await state(b)).text,original);
  await b.locator('#v2-edit-right').click();assert.equal((await state(b)).readOnly,true);
  await edit(a,'WP09B saved ');
  const updated='WP09B saved '+original;
  await a.waitForFunction(text=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===text&&!p.getState().dirty;},updated,{timeout:30000});
  await a.locator('#v2-edit-right').click();
  await a.waitForFunction(()=>document.querySelector('#v2-edit-right').dataset.editable==='false');
  await b.locator('#v2-edit-right').click();
  await b.waitForFunction(()=>document.querySelector('#v2-edit-right').dataset.editable==='true',null,{timeout:30000});
  assert.equal((await state(b)).text,updated);assert.equal((await state(a)).readOnly,true);
  await edit(a,'BLOCKED AGAIN ');assert.equal((await state(a)).text,updated);
  await edit(b,'SECOND ');
  await b.waitForFunction(text=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===text&&!p.getState().dirty;},'SECOND '+updated,{timeout:30000});
  console.log('WP09B2_BROWSER_PASS',name,'two hostnames; read-only transaction rejection; persisted text; release and reload');
 }finally{await browser?.close();lines.close();proc.kill();}
}
