import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url);
const read=path=>readFileSync(new URL(path,root));
const pin=JSON.parse(read('ui/shared/ag-table-browser.source.json'));
test('exact published V2 source package and existing dependencies',()=>{
 assert.equal(pin.sourceCommit,'ec5ee2942099876ccc30b9a3cc63eb5ee11a8b47');
 assert.equal(pin.gitBlob,'b4112697f4adb107c7413f2098b82208eb4d1393');
 for(const [path,hash] of Object.entries(pin.sha256))assert.equal(createHash('sha256').update(read(path)).digest('hex'),hash,path);
 assert.equal(JSON.parse(read('package.json')).dependencies['ag-grid-community'],pin.agGridCommunity);
 assert.match(read('ui/frame/frame.js').toString(),/mountAGTableBrowser\(sqlHost,/);
 assert.doesNotMatch(read('ui/transm/table-schema.js').toString(),/createGrid|setGridOption/);
});
