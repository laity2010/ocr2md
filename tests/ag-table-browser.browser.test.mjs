/** Direct browser contract of the extracted reusable module, not V2 business. */
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium,webkit} from 'playwright';
const server=await createServer({configFile:false,root:process.cwd(),server:{host:'127.0.0.1',port:0}});
try{
 await server.listen();const url='http://127.0.0.1:'+server.httpServer.address().port+'/tests/ag-table-browser.fixture.html';
 for(const [name,engine] of [['Chromium',chromium],['iPad-WebKit',webkit]]){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage({viewport:{width:850,height:800},hasTouch:true});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(url);await page.waitForFunction(()=>window.contract?.port.getDisplayedRows().length===3);
   const state=()=>page.evaluate(()=>({ids:contract.port.getDisplayedRows().map(x=>x.id),cols:contract.port.getColumns().map(x=>x.field),model:contract.port.getFilterModel(),width:contract.port.getColumnState().find(x=>x.colId==='type').width}));
   assert.deepEqual((await state()).cols,['id','type','value']);
   const filter=page.locator('.ag-header-cell[col-id="type"] .ag-header-cell-filter-button');
   if(name==='iPad-WebKit')await filter.tap();else await filter.click();
   const popup=page.locator('.ocr-enum-filter[aria-label="Type 筛选"]:visible');
   await popup.waitFor();
   const check=v=>popup.locator('[data-filter-value="'+v+'"] input');
   await check('all').uncheck();await check('title').check();
   await page.waitForFunction(()=>contract.port.getDisplayedRows().length===1);
   assert.deepEqual((await state()).ids,[2]);
   await check('text').check();await page.waitForFunction(()=>contract.port.getDisplayedRows().length===2);
   assert.deepEqual((await state()).ids,[1,2]);
   const model=(await state()).model;
   await page.evaluate(()=>{contract.port.setRows([]);contract.port.setRows(contract.rows);});
   await page.waitForFunction(()=>contract.port.getDisplayedRows().length===2);
   assert.deepEqual((await state()).model,model);
   await check('all').check();await page.waitForFunction(()=>contract.port.getDisplayedRows().length===3);
   await page.keyboard.press('Escape');
   await page.locator('.ag-header-cell[col-id="value"] .ag-header-cell-text').click();
   await page.waitForFunction(()=>contract.port.getDisplayedRows()[0]?.id===2);
   assert.deepEqual((await state()).ids,[2,3,1]);
   await page.evaluate(()=>contract.port.fitColumns({type:165}));assert.equal((await state()).width,165);
   const handle=page.locator('.ag-header-cell[col-id="type"] .ag-header-cell-resize');
   const rect=await handle.boundingBox();assert(rect);
   await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await page.mouse.down();await page.mouse.move(rect.x+rect.width/2+35,rect.y+rect.height/2,{steps:6});await page.mouse.up();
   const manual=(await state()).width;assert(manual>165);
   // AG delivers finished columnResized asynchronously. Model a completed
   // drag before the next user operation (not three operations in one tick).
   await page.waitForTimeout(200);
   await page.evaluate(()=>contract.port.fitColumns({type:120}));
   assert.equal((await state()).width,manual);
   await page.evaluate(()=>contract.port.setColumns(contract.cols,'other'));
   await page.evaluate(()=>contract.port.setColumns(contract.cols,'fixture'));
   assert.equal((await state()).width,manual);
   assert.equal(await page.evaluate(()=>contract.port.focusRow('id',2)),true);
   await page.waitForFunction(()=>document.querySelector('.ag-row-selected [col-id="id"]')?.textContent==='2');
   await page.locator('.ag-row-selected [col-id="value"]').click();
   await page.waitForFunction(()=>contract.clicks.length===1);
   assert.deepEqual(await page.evaluate(()=>contract.clicks),[2]);
   await page.evaluate(()=>contract.port.setRowHeight(60));
   await page.waitForFunction(()=>Math.abs(document.querySelector('.ag-row').getBoundingClientRect().height-60)<2);
   assert.equal(await page.evaluate(()=>contract.port.focusRow('id',999)),false);
   await page.evaluate(()=>contract.resource.dispose());assert.equal(await page.locator('.ag-root-wrapper').count(),0);
   assert.deepEqual(errors,[]);console.log('PUBLIC_AG_TABLE_BROWSER_PASS',name,'columns/rows/native filter/refresh/sort/fit/manual width/focus/row height/dispose');
  }finally{await browser.close();}
 }
}finally{await server.close();}
