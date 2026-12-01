/** Saved V2 snapshot -> the SAME review-state MDLine index as live CM6.
 * Stateless, read-only adapter. No DB, no classification in downstream states.
 */
import {readFileSync} from 'node:fs';
import {Text} from '@codemirror/state';
import {createMdLineIndex} from '../ui/v2-md-line-index.js';
const snapshot=JSON.parse(readFileSync(0,'utf8'));
if(snapshot.schema!=='v2-logical-md/v3')throw Error('real LF snapshot required');
const intervals=snapshot.segments.map(s=>({
 logicalId:s.logicalId,baseBlockId:s.baseBlockId,logicalOrder:s.logicalOrder,
 blockType:s.blockType,p:s.p,b:s.b,s:s.s,from:s.startUtf16,to:s.endUtf16,
}));
const index=createMdLineIndex(Text.of(snapshot.markdown.split('\n')),intervals);
// md_line is already supplied in the document + offsets.
process.stdout.write(JSON.stringify(index.rows.map(({md_line,block_type,...attributes})=>attributes)));
