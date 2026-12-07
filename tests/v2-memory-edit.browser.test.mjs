/** WP09D4 actual browser typing, offline, short lease, SQL and two origins. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium,webkit} from 'playwright';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const key='ocr2md.lab-ocr-v2-frame.settings.json.v1';
for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]].filter(([n])=>!process.env.V2_TEST_BROWSER||n===process.env.V2_TEST_BROWSER)){
 const proc=spawn('python3',['tests/test_v2_edit_lease_http.py','--serve'],{stdio:['ignore','pipe','inherit']});
 const lines=createInterface({input:proc.stdout});let browser,unblock;
 try{
 const cfg=await new Promise((r,j)=>{lines.once('line',l=>{try{r(JSON.parse(l))}catch(e){j(e)}});proc.once('exit',c=>j(Error('fixture exit '+c)));});
 browser=await engine.launch({headless:true});
 const errors=[];
 async function boot(host){
  const url='http://'+host+':'+cfg.port+'/labs/lab-ocr-v2/';
  const page=await browser.newPage({viewport:{width:1180,height:850},hasTouch:true,...(name==='WebKit'?{userAgent:'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
  page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message)});
  const log=[],timeline=[];page.on('request',r=>{const op=new URL(r.url()).pathname.split('/').at(-1);if(['edit-acquire','edit-release','md-commit','structure-commit'].includes(op)){log.push(op);timeline.push([Date.now(),op]);}});page.on('requestfailed',r=>{if(r.url().endsWith('/edit-acquire'))console.log('ACQUIRE_FAILED',name,r.failure()?.errorText,JSON.stringify(timeline));});
  await page.context().addCookies([{name:'fixture',value:'allowed',url}]);
  await page.addInitScript(({key,folder})=>localStorage.setItem(key,JSON.stringify({settings:{
   'globalUi.font.family':{key:'family',category1:'全局 UI',category2:'字体',comment:'Sarasa',value:'Sarasa',range:{kind:'readonly'}},
   'globalUi.font.size':{key:'size',category1:'全局 UI',category2:'字体',comment:'字号',value:16,range:{min:8,max:32,step:1}},
   'workspace.dataDirectory':{key:'dataDirectory',category1:'工作区',category2:'目录',comment:'资料目录绑定',value:folder,range:{kind:'server-directory'}}
  }})),{key,folder:cfg.folder});
  await page.route('https://cdn-mineru.openxlab.org.cn/**',r=>r.abort());
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForFunction(()=>{const p=document.querySelector('#workspace #editor')?.v2SourcePort;return p?.getState().loaded&&!p.getState().readOnly;},null,{timeout:45000});
  if(!await page.locator('#workspace').isVisible())await page.locator('#settings-workspace .ocr-source-file-select').evaluate(el=>{el.value='sql:logical_block';el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.locator('#workspace').waitFor({state:'visible'});
  return {page,url,log,timeline};
 }
 const a=await boot('127.0.0.1'),b=await boot('localhost');
 const snap=x=>x.page.locator('#workspace #editor').evaluate(el=>{const p=el.v2SourcePort;return {state:p.getState(),text:p.getMarkdown(),rowCount:p.getState().blockCount,structure:p.getStructureRows()};});
 const sql=async x=>{const r=await x.page.request.get(x.url+'api/mineru-base/markdown?'+new URLSearchParams({workspace:cfg.folder}));assert.equal(r.status(),200);return (await r.json()).markdown;};
 const sqlText=()=>JSON.parse(execFileSync('python3',['-c','import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]+"/ocr2md.v2.sqlite"); print(json.dumps([r[0] for r in c.execute("select md_block from logical_block order by logical_order,logical_id")]))',cfg.folder],{encoding:'utf8',maxBuffer:16*1024*1024})).join('');
 const saved=async(x,text)=>x.page.waitForFunction(t=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown()===t&&!p.getState().dirty;},text,{timeout:45000});
 const text=async x=>x.page.locator('#workspace #editor').evaluate(el=>el.v2SourcePort.getMarkdown());
 const type=async(x,marker)=>{const before=await text(x);
   await x.page.locator('#workspace #editor').evaluate(el=>{const p=el.v2SourcePort,v=p.getEditorView();const row=p.getIntervals().find(r=>r.to-r.from>12);p.locateLogicalId(row.logicalId);v.dispatch({selection:{anchor:row.from}});v.focus();});
   const at=await x.page.locator('#workspace #editor').evaluate(el=>el.v2SourcePort.getEditorView().state.selection.main.head);
   await x.page.keyboard.insertText(marker);const after=await x.page.locator('#workspace #editor').evaluate(el=>({text:el.v2SourcePort.getMarkdown(),state:el.v2SourcePort.getState()}));
   assert.equal(after.text,before.slice(0,at)+marker+before.slice(at));assert(!after.state.readOnly&&after.state.dirty);return after.text;
 };
 const baseline=await snap(a);assert.equal((await snap(b)).text,baseline.text);
 assert.equal(a.log.length,0);assert.equal(b.log.length,0);
 if(process.env.V2_TEST_ACTIONS==='1'){
  const page=a.page;
  const seed=await type(a,'D4_SEARCH_MARK');
  const firstRelease=page.waitForResponse(r=>r.url().endsWith('/edit-release')&&r.ok(),{timeout:45000});
  await saved(a,seed);await firstRelease;
  await page.locator('#v2-source-search').click();
  const panel=page.locator('#workspace #editor .cm-search');
  await panel.locator('input[name=search]').fill('D4_SEARCH_MARK');await panel.locator('input[name=search]').dispatchEvent('change');
  await panel.locator('input[name=replace]').fill('D4_ACK_MARK');await panel.locator('input[name=replace]').dispatchEvent('change');
  let forwarded;const ackSent=new Promise(r=>forwarded=r);
  await page.route('**/api/mineru-base/md-commit',async route=>{const response=await route.fetch();assert.equal(response.status(),200);await route.abort();forwarded();},{times:1});
  const releaseLost=page.waitForResponse(r=>r.url().endsWith('/edit-release')&&r.ok(),{timeout:45000});
  await panel.locator('button[name=replaceAll]').click();await ackSent;await releaseLost;
  const ack=seed.replaceAll('D4_SEARCH_MARK','D4_ACK_MARK');
  assert.equal(await text(a),ack);assert.equal(sqlText(),ack);assert((await snap(a)).state.dirty);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await saved(a,ack);
  assert.equal(a.log.filter(op=>op==='md-commit').length,2,'lost response must not duplicate commit');
  await page.locator('#v2-source-search').click();
  // End the recovered short lease before media paste.
  await page.waitForTimeout(6500);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7xkAAAAASUVORK5CYII=','base64');
  const path='media/'+createHash('sha256').update(png).digest('hex').slice(0,24)+'.png';
  const uploaded=page.waitForResponse(r=>r.url().includes('/media-paste?')&&r.ok(),{timeout:45000});
  await page.locator('#workspace #editor').evaluate((el,b64)=>{
    const p=el.v2SourcePort,v=p.getEditorView(),row=p.getIntervals().find(r=>r.to-r.from>12);
    v.dispatch({selection:{anchor:row.from+1}});v.focus();
    const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))],'paste.png',{type:'image/png'}));
    v.contentDOM.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
  },png.toString('base64'));
  await uploaded;
  await page.waitForFunction(path=>{const p=document.querySelector('#workspace #editor').v2SourcePort;return p.getMarkdown().includes('![]('+path+')')&&!p.getState().dirty;},path,{timeout:45000});
  const withImage=await text(a);
  assert.equal(sqlText(),withImage);assert.deepEqual(readFileSync(join(cfg.folder,path)),png);
  assert.deepEqual((await snap(a)).structure,baseline.structure);
  assert.deepEqual(errors,[]);
  console.log('WP09D4_NATIVE_SEARCH_MEDIA_ACK_PASS',name,'actual replaceAll, lost ACK and reconnect, no duplicate commit, authorized image bytes and CAS reference');
  continue;
 }

 await a.page.context().setOffline(true);
 let local=await type(a,'D4离线校正');
 await a.page.waitForTimeout(1200);
 assert.equal(a.log.length,0,'offline input no lease requests');
 await a.page.locator('#workspace #undo').click();assert.equal((await snap(a)).text,baseline.text);
 await a.page.locator('#workspace #redo').click();assert.equal((await snap(a)).text,local);
 assert.equal(await sql(b),baseline.text);
 let started,grantAt;const grant=new Promise(r=>started=r),hold=new Promise(r=>unblock=r);
 await a.page.route('**/api/mineru-base/edit-acquire',async r=>{grantAt=Date.now();started();await hold;await r.continue();},{times:1});
 await a.page.context().setOffline(false);await a.page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await Promise.race([grant,a.page.waitForTimeout(15000).then(()=>{throw Error('idle acquire absent')})]);
 local=await type(a,'D4等待写权仍可输入');
 assert.equal(a.log.filter(x=>x==='md-commit').length,0);assert.equal(sqlText(),baseline.text);
 const released=a.page.waitForResponse(r=>r.url().endsWith('/edit-release')&&r.ok(),{timeout:45000});
 console.log('WP09D4_GRANT_HOLD_MS',name,Date.now()-grantAt);unblock();await saved(a,local);await released;
 assert.equal(await sql(a),local);assert.deepEqual((await snap(a)).structure,baseline.structure);
 console.log('WP09D4_FIRST_TIMELINE',name,JSON.stringify(a.timeline));assert.equal(a.log.filter(x=>x==='edit-acquire').length,1);assert.equal(a.log.filter(x=>x==='md-commit').length,1);
 await a.page.waitForTimeout(1200);assert.equal(a.log.filter(x=>x==='edit-acquire').length,1);
 console.log('WP09D4_OFFLINE_IDLE_PASS',name,baseline.rowCount,'native Unicode input, undo/redo, pending grant, one commit/release');
 await b.page.evaluate(()=>window.dispatchEvent(new Event('focus')));await saved(b,local);
 await b.page.context().setOffline(true);
 const divergent=await type(b,'D4本地冲突');
 const remote=await type(a,'D4远端修改');
 const releaseA=a.page.waitForResponse(r=>r.url().endsWith('/edit-release')&&r.ok(),{timeout:45000});
 await saved(a,remote);await releaseA;
 const releaseB=b.page.waitForResponse(r=>r.url().endsWith('/edit-release')&&r.ok(),{timeout:45000});
 await b.page.context().setOffline(false);await b.page.evaluate(()=>window.dispatchEvent(new Event('online')));await releaseB;
 const conflict=await snap(b);assert.equal(conflict.text,divergent);assert(conflict.state.dirty&&!conflict.state.readOnly);assert.equal(await sql(a),remote);
 assert.equal(b.log.filter(x=>x==='md-commit').length,0);
 const more=await type(b,'继续输入');assert.notEqual(more,divergent);
 await b.page.locator('#workspace #undo').click();
 assert.equal((await snap(b)).text,divergent);assert.equal(await sql(a),remote);
 assert.deepEqual(errors,[]);
 const fresh=await boot('127.0.0.1');assert.equal((await snap(fresh)).text,remote);
 assert.deepEqual((await snap(fresh)).structure,baseline.structure);
 console.log('WP09D4_CONFLICT_REOPEN_PASS',name,'real SQLite, no remote overwrite, continued local typing, history and fresh reader');
 }finally{unblock?.();await browser?.close();proc.kill();lines.close();}
}
