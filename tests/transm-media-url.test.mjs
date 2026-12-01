import test from 'node:test';
import assert from 'node:assert/strict';
import {mediaFileUrl} from '../ui/transm/media-url.js';
test('exact V2 authorized GET contract encodes workspace and relative path',()=>{
 const path='media/0123456789abcdef01234567.png',workspace='/资料/Book & #2';
 const u=new URL(mediaFileUrl(workspace,path),'https://example.test');
 assert.equal(u.pathname,'/labs/lab-ocr-v2/api/mineru-base/media-file');
 assert.deepEqual([...u.searchParams],[['workspace',workspace],['path',path]]);
 for(const extension of ['jpg','jpeg','png','gif','webp'])assert(mediaFileUrl(workspace,path.replace(/png$/,extension)));
 for(const bad of [null,'','../'+path,'/etc/passwd','media/../secret','media/0123456789abcdef01234567.svg',path+'?x=1','https://example.test/'+path,'media/%2e%2e/secret'])assert.equal(mediaFileUrl(workspace,bad),null);
 assert.equal(mediaFileUrl('',path),null);
 assert.equal(mediaFileUrl('relative',path),null);
});
