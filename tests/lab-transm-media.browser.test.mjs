import {authorityReply} from './transm-mdline-fixture.mjs';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium,webkit} from 'playwright';
import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
const socket=createServer();
await new Promise(r=>socket.listen(0,'127.0.0.1',r));
const port=String(socket.address().port);
await new Promise(r=>socket.close(r));
const HOST='http://127.0.0.1:'+port+'/labs/lab-transm/';
const server=spawn('node',['node_modules/vite/bin/vite.js','preview','--config','labs/lab-transm/vite.config.mjs','--host','127.0.0.1','--port',port,'--strictPort'],{stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',b=>log+=b);server.stderr.on('data',b=>log+=b);
try{
 for(let i=0;i<100;i++){try{if((await fetch(HOST)).ok)break;}catch{}if(i===99)throw Error(log);await sleep(200);}
 for(const [name,engine] of [['Chromium',chromium],['iPad-WebKit',webkit]]){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage({viewport:name==='iPad-WebKit'?{width:774,height:1032}:{width:1180,height:860},hasTouch:true});

   const errors=[],mediaRequests=[],wrongRequests=[],writes=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/labs/lab-transm/media/'))wrongRequests.push(r.url());});
   const root='/demo/books',paths=[root+'/第一册',root+'/第二册'];
   const imgPath='media/0123456789abcdef01234567.png';
   const secondPath='media/abcdef0123456789abcdef01.png';
   const md='>![](<'+imgPath+'>)\n\n';
   const html='<img src="'+secondPath+'" alt="html-image">\n\n';
   const raw='Heding! abc?\n';
   const sources=[{source_line:1,sentence_index:0,raw:md,translatable:false,protected:[]},{source_line:3,sentence_index:0,raw,translatable:true,protected:[]},{source_line:4,sentence_index:0,raw:html,translatable:false,protected:[]}];
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/9sAAAAASUVORK5CYII=','base64');
   await page.route('**/labs/lab-frame/api/workspace-io/session',r=>r.fulfill({json:{authorized:true}}));
   await page.route('**/labs/lab-frame/api/workspace-io/roots',r=>r.fulfill({json:{allowedRoots:[root]}}));
   await page.route('**/labs/lab-frame/api/workspace-io/browse?*',r=>{
    const path=new URL(r.request().url()).searchParams.get('path');
    return r.fulfill({json:{path,children:path===root?paths.map(p=>({path:p,name:p.split('/').at(-1)})):[]}});
   });
   await page.route('**/labs/lab-frame/api/workspace-io/probe',r=>r.fulfill({json:{verified:true,readable:true,writable:true}}));
   await page.route('**/labs/lab-transm/api/transm/**',r=>{
    const u=new URL(r.request().url()),path=u.searchParams.get('workspace');
    if(r.request().method()!=='GET'){writes.push(r.request().method());return r.fulfill({status:403,json:{error:'unexpected write'}});}
    assert(paths.includes(path));
    const task=createHash('sha256').update(path).digest('hex');
    const rows=['gpt','muse'].map((ai,i)=>({source_line:3,sentence_index:0,AI_ID:ai,corrected:i?'Heading abc?\n':'Heading abc.\n',translated:'标题',target_language:'zh-CN',task_id:task,fingerprint:'d'.repeat(64),result_sha256:'e'.repeat(64)}));
    return r.fulfill({json:authorityReply({schema:'ocr2md-transm/v1',state:'ready',task_id:task,source_rows:sources,rows,stale_rows:[],adoption_revision:'a'.repeat(64)})});
   });
   await page.route('**/labs/lab-ocr-v2/api/mineru-base/media-file?*',r=>{
    assert.equal(r.request().method(),'GET');
    const u=new URL(r.request().url()),workspace=u.searchParams.get('workspace'),path=u.searchParams.get('path');
    assert(paths.includes(workspace));assert([imgPath,secondPath].includes(path));
    mediaRequests.push({workspace,path});
    return r.fulfill({contentType:'image/png',body:png});
   });
   await page.goto(HOST,{waitUntil:'domcontentloaded'});
   const settings=page.locator('#settings-workspace'),workspace=page.locator('#workspace'),preview=page.locator('#transm-md-preview');
   const waitStatus=s=>page.waitForFunction(s=>document.querySelector('#status')?.textContent.includes(s),s);
   const chooseNav=async(scope,value)=>{const wrapper=scope.locator('.ocr-navigation-files.ts-wrapper');if(!(await wrapper.evaluate(el=>el.classList.contains('dropdown-active'))))await wrapper.locator('.ts-control').click();await page.locator('.ocr-navigation-popup-files:visible [data-value="'+value+'"]').click();};
   async function bind(path){
    await settings.locator('.ag-row',{hasText:'dataDirectory'}).click();await page.getByRole('button',{name:'打开目录树'}).click();
    const tree=page.locator('wa-tree-item[data-path="'+root+'"]');await tree.waitFor();
    if(!(await tree.evaluate(el=>el.expanded)))await tree.locator('[part="expand-button"]').first().click();
    const child=page.locator('wa-tree-item[data-path="'+path+'"]');await child.waitFor();await child.locator('[part="item"]').first().click();await page.getByRole('button',{name:'采用选中目录'}).click();
    await waitStatus('已有翻译表');await chooseNav(settings,'transm');await waitStatus('✓ 翻译表 · 2 条');
   }
   const all=workspace.getByRole('checkbox',{name:'全部',exact:true});
   const cmText=()=>workspace.locator('#editor .cm-content').evaluate(el=>el.cmTile.root.view.state.doc.toString());
   async function verify(path){
    assert.equal(await all.isChecked(),false);
    assert.equal(await preview.locator('img').count(),0);
    assert.equal(await cmText(),raw);
    await all.check();
    await page.waitForFunction(()=>{const images=[...document.querySelectorAll('#transm-md-preview img')];return images.length===2&&images.every(img=>img.complete&&img.naturalWidth>0);});
    assert.equal(await cmText(),md+raw+html);
    const values=await preview.locator('img').evaluateAll(imgs=>imgs.map(img=>({workspace:new URL(img.src).searchParams.get('workspace'),path:new URL(img.src).searchParams.get('path'),width:img.naturalWidth})));
    assert.deepEqual(values,[{workspace:path,path:imgPath,width:1},{workspace:path,path:secondPath,width:1}]);
    assert(mediaRequests.some(x=>x.workspace===path&&x.path===imgPath));
    assert(mediaRequests.some(x=>x.workspace===path&&x.path===secondPath));
    // Clicking a rendered image still resolves its actual source MDLine.
    await preview.locator('img').first().click();
    await page.waitForFunction(()=>document.querySelector('#editor .cm-content').cmTile.root.view.state.selection.main.head===0);
    await all.uncheck();assert.equal(await preview.locator('img').count(),0);
   }
   await bind(paths[0]);await verify(paths[0]);
   await chooseNav(workspace,'settings');await waitStatus('已有翻译表');
   await bind(paths[1]);await verify(paths[1]);
   assert.deepEqual(wrongRequests,[]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log(name,'local media decode, RAW unchanged, filter, navigation, directory isolation PASS',mediaRequests.length);
  }finally{await browser.close();}
 }
}finally{server.kill('SIGTERM');}
