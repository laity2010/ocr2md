/** WP09A actual native CM6 search controls against disposable SQLite. */
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
const dist=resolve('labs/lab-ocr-v2/dist'),prefix='/labs/lab-ocr-v2/';
const py=(folder,code,args={})=>JSON.parse(execFileSync('python3',['-c',
 'import sys,json,base64\nfrom pathlib import Path\nsys.path.insert(0,"tests")\nfrom test_v2_owned_edit import *\nfrom test_v2_media_paste import call\nfolder=Path(sys.argv[1]);args=json.load(sys.stdin)\n'+code,folder],
 {input:JSON.stringify(args),encoding:'utf8',maxBuffer:32*1024*1024}));
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
for(const [name,engine] of [['chromium',chromium],['ipad-webkit',webkit]]){
 const folder=mkdtempSync(join(tmpdir(),'wp09a-search-')),initial=py(folder,String.raw`import re
prepare_owned_book(folder)
rows=load(folder)
changes=[]
for i,r in enumerate(rows[:2]):
    old=r.markdown_text
    suffix=old[len(old.rstrip(chr(10))):]
    body='WP09A_MARK alpha WP09A_MARK WP09A_END' if i==0 else 'WP09A_START WP09A_MARK beta'
    changes.append(dict(logicalId=r.logical_id,before=old,after=body+suffix))
owned_commit(folder,changes)
print(json.dumps(base.existing_markdown(folder),ensure_ascii=False))`);
 const writes=[],errors=[];
 const server=createServer(async(req,res)=>{
  const send=(status,data,type='application/json')=>{const body=Buffer.isBuffer(data)?data:Buffer.from(type==='application/json'?JSON.stringify(data):data);res.writeHead(status,{'Content-Type':type,'Content-Length':body.length,'Cache-Control':'no-store'});res.end(body);};
  try{
   const u=new URL(req.url,'http://127.0.0.1'),op=u.pathname.split('/').at(-1);
   if(u.pathname.startsWith('/labs/lab-frame/api/workspace-io/')){
    if(op==='roots')return send(200,{allowedRoots:[folder]});
    if(op==='probe')return send(200,{verified:true,readable:true,writable:true});
    if(op==='session')return send(200,{authorized:true});
    return send(404,{error:'not used'});
   }
   if(u.pathname.startsWith(prefix+'api/mineru-base/')){
    const q={};for(const [k,v] of u.searchParams)q[k]=[v];
    if(op==='pdf-map'||op==='pdf')return send(404,{error:'No PDF in isolated paste smoke'});
    if(op==='media-file'){
     const r=py(folder,'data,mime=base.dispatch("media-file","GET",folder,{},args["query"],Stub())\nprint(json.dumps({"bytes":base64.b64encode(data).decode(),"mime":mime}))',{query:q});return send(200,Buffer.from(r.bytes,'base64'),r.mime);
    }
    const chunks=[];if(req.method==='POST')for await(const chunk of req)chunks.push(chunk);
    const payload=req.method==='POST'?JSON.parse(Buffer.concat(chunks).toString()):{};
    if(req.method==='POST'){assert.equal(op,'md-commit');assert(payload.changes.length>0);writes.push(payload);}
    const r=py(folder,'try:\n result=base.dispatch(args["op"],args["method"],folder,args["payload"],args["query"],Stub())\n print(json.dumps({"status":200,"body":result},ensure_ascii=False))\nexcept base.BaseError as e:\n print(json.dumps({"status":e.status,"body":{"error":str(e)}}))',{op,method:req.method,payload,query:q});
    return send(r.status,r.body);
   }
   if(u.pathname.startsWith(prefix)){
    const f=resolve(dist,u.pathname.slice(prefix.length)||'index.html');
    if(f.startsWith(dist+sep)&&statSync(f,{throwIfNoEntry:false})?.isFile())return send(200,readFileSync(f),types[extname(f)]||'application/octet-stream');
   }
   return send(404,'not used','text/plain');
  }catch(e){errors.push(e.message);console.error('WP09A_WORKBENCH_HTTP',e);send(500,{error:e.message});}
 });
 let browser;
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+prefix;
  browser=await engine.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1180,height:850},hasTouch:true,...(name==='ipad-webkit'?{userAgent:'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}:{})});
  page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(path=>localStorage.setItem('ocr2md.lab-ocr-v2-frame.settings.json.v1',JSON.stringify({settings:{
   'globalUi.font.family':{key:'family',category1:'全局 UI',category2:'字体',comment:'Sarasa',value:'Sarasa',range:{kind:'readonly'}},
   'globalUi.font.size':{key:'size',category1:'全局 UI',category2:'字体',comment:'字号',value:16,range:{min:8,max:32,step:1}},
   'workspace.dataDirectory':{key:'dataDirectory',category1:'工作区',category2:'目录',comment:'资料目录绑定',value:path,range:{kind:'server-directory'}}
  }})),folder);
  await page.route('https://cdn-mineru.openxlab.org.cn/**',r=>r.abort());
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForFunction(()=>document.querySelector('#settings-workspace .ocr-source-file-select option[value="sql:logical_block"]')&&document.querySelector('#workspace #editor')?.v2SourcePort?.getState().loaded,null,{timeout:30000});
  await page.locator('#settings-workspace .ocr-source-file-select').evaluate(select=>{select.value='sql:logical_block';select.dispatchEvent(new Event('change',{bubbles:true}));},undefined,{timeout:10000});
  await page.waitForFunction(()=>document.querySelector('#workspace #editor')?.v2SourcePort?.getState().loaded&&document.querySelector('#workspace').getBoundingClientRect().width>0,null,{timeout:20000});
  const source=page.locator('#workspace #editor');
  const searchButton=page.locator('#workspace #v2-source-search');
  const before=await source.evaluate(el=>({text:el.v2SourcePort.getMarkdown(),structure:el.v2SourcePort.getStructureRows()}));
  assert.equal(before.text,initial.markdown);
  const saved=async(text,count)=>{
   await page.waitForFunction(text=>{const p=document.querySelector('#workspace #editor')?.v2SourcePort;return p?.getMarkdown()===text&&!p.getState().dirty;},text,{timeout:30000});
   assert.equal(writes.length,count);
   assert.equal(py(folder,'print(json.dumps(base.existing_markdown(folder),ensure_ascii=False))').markdown,text);
   assert.deepEqual(await source.evaluate(el=>el.v2SourcePort.getStructureRows()),before.structure);
  };
  await searchButton.click();
  const panel=source.locator('.cm-search');
  assert(await panel.isVisible());assert.equal(await searchButton.getAttribute('aria-pressed'),'true');
  const query=panel.locator('input[name=search]'),replacement=panel.locator('input[name=replace]');
  await query.fill('WP09A_MARK');await query.dispatchEvent('change');
  await replacement.fill('WP09A_NEW');await replacement.dispatchEvent('change');
  await source.evaluate(el=>{const view=el.v2SourcePort.getEditorView();view.dispatch({selection:{anchor:0}});});
  await panel.locator('button[name=next]').click();
  assert.equal(await source.evaluate(el=>{const v=el.v2SourcePort.getEditorView();return v.state.sliceDoc(v.state.selection.main.from,v.state.selection.main.to);}), 'WP09A_MARK');
  assert.equal(writes.length,0);
  await panel.locator('button[name=replace]').click();
  const once=before.text.replace('WP09A_MARK','WP09A_NEW');await saved(once,1);
  await panel.locator('button[name=replaceAll]').click();
  const all=once.replaceAll('WP09A_MARK','WP09A_NEW');await saved(all,2);
  assert.equal(writes[1].changes.length,2);
  // Native replacement that would merge two logical owners must be rejected atomically.
  const cross=all.match(/WP09A_END\n+WP09A_START/)[0];
  await panel.locator('input[name=re]').check();
  await query.fill(cross.replaceAll('\n','\\n'));await query.dispatchEvent('change');
  await replacement.fill('BAD_MERGE');await replacement.dispatchEvent('change');
  await panel.locator('button[name=replaceAll]').click();
  await page.waitForTimeout(1100);
  assert.equal(writes.length,2);assert.equal(await source.evaluate(el=>el.v2SourcePort.getMarkdown()),all);
  await searchButton.click();assert.equal(await panel.count(),0);
  await page.locator('#workspace #undo').click();await saved(once,3);
  await page.locator('#workspace #undo').click();await saved(before.text,4);
  await page.locator('#workspace #redo').click();await saved(once,5);
  await page.locator('#workspace #redo').click();await saved(all,6);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(text=>document.querySelector('#workspace #editor')?.v2SourcePort?.getMarkdown()===text,all,{timeout:40000});
  assert.equal(writes.length,6);assert.deepEqual(errors,[]);
  console.log('WP09A_SEARCH_WORKBENCH_PASS',name,'find/replace/replace all across owners; rejected cross-boundary; undo/redo; actual SQLite reload');
 }catch(e){console.error('WP09A_WORKBENCH_FAILURE',name,errors,writes.length);throw e;}
 finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));rmSync(folder,{recursive:true,force:true});}
}

