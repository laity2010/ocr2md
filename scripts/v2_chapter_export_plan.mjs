/** Read-only SQL snapshot -> the exact CM6 chapter projection. */
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Text} from '@codemirror/state';
import {createMdLineIndex} from '../ui/v2-md-line-index.js';
import {planChapterFiles} from '../ui/v2-chapter-boundary.js';
import {stateFromRows,validateChapterState} from '../ui/v2-chapter-state.js';
const {snapshot,start}=JSON.parse(readFileSync(0,'utf8'));
if(snapshot.schema!=='v2-logical-md/v3')throw Error('real LF snapshot required');
const intervals=snapshot.segments.map(s=>({
 logicalId:s.logicalId,baseBlockId:s.baseBlockId,logicalOrder:s.logicalOrder,
 blockType:s.blockType,p:s.p,b:s.b,s:s.s,from:s.startUtf16,to:s.endUtf16,
}));
const index=createMdLineIndex(Text.of(snapshot.markdown.split('\n')),intervals);
const state=snapshot.chapterStateSchema===1?validateChapterState(index,stateFromRows(snapshot.chapterStates)):null;
const result=planChapterFiles(index,snapshot.markdown,start,state);
result.boundariesSha256=createHash('sha256').update(JSON.stringify(result.boundaries)).digest('hex');
process.stdout.write(JSON.stringify(result));
