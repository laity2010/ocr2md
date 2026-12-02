import assert from 'node:assert/strict';
import {EditorState} from '@codemirror/state';
import {composeOwnedSource} from '../ui/v2-block-source.js';
import {createMdLineIndex} from '../ui/v2-md-line-index.js';
import {projectV2NoteMatch,resolveV2NoteEndpoint} from '../ui/v2-note-match.js';
import {planContinuousNotes} from '../ui/v2-note-split.js';
import {createV2NoteSession} from '../ui/v2-note-session.js';
import {planV2NoteConversion} from '../ui/v2-note-conversion.js';

const block=(text,i)=>({logicalId:i+1,baseBlockId:i+1,logicalOrder:i+1,blockType:'text',p:0,b:i,s:0,parentId:null,markdownText:text+'\n\n'});
const input=[
 '# 导论','正文$^{1}$，正文$^{2}$，正文$^{3}$，正文$^{4}$。',
 '普通列表 1. text 2. text','数学 $x^{5}$；\x60$^{6}$\x60；<!-- $^{7}$ -->；[link $^{8}$](url)；$$^{9}$$',
 '# 注释','## 导论','1. Kramer, Dynamic of Destruction, 8–9. 2. New York Times, September 29, 1914. 3. Kramer, Dynamic of Destruction, 30. 4. Lloyd George, War Memoirs, vol. I, 52.',
 '## 紧凑排版','1. Smith, p. 12.2.Jones, p. 33.','34. 3. Green. 4. Brown.',
 '## 歧义','1. See Chapter 2. For details. 2. Real note. 3. Last.',
 '## 跨行','1. A. 2. B.','A continuation. 3. C. 4. D.',
 '# 参考文献','1. Outside. 2. No edit.',
].map(block);
function snapshot(rows){
 const composed=composeOwnedSource(rows);
 return createMdLineIndex(EditorState.create({doc:composed.source}).doc,composed.blocks);
}
const index=snapshot(input),scan=projectV2NoteMatch(index);
assert.deepEqual(scan.index.references.filter(r=>r.evidence.rule_id==='ref.latex-sup').map(r=>r.raw),['$^{1}$','$^{2}$','$^{3}$','$^{4}$']);
const plans=planContinuousNotes(index,scan.index.references);
assert.equal(plans.length,4);
const [intro,tight,ambiguous,cross]=plans;
assert.equal(intro.last,4);assert.equal(intro.referenceMax,4);
assert.equal(intro.updates[0].afterText,'1. Kramer, Dynamic of Destruction, 8–9.\n2. New York Times, September 29, 1914.\n3. Kramer, Dynamic of Destruction, 30.\n4. Lloyd George, War Memoirs, vol. I, 52.');
assert.equal(tight.updates[0].afterText,'1. Smith, p. 12.\n2. Jones, p. 33.');
assert.equal(tight.updates[1].afterText,'34.\n3. Green.\n4. Brown.');
assert.match(ambiguous.reason,/多个可行/);assert.equal(ambiguous.updates.length,0);assert.equal(ambiguous.reviewRows.length,1);
assert.equal(cross.updates[1].afterText,'A continuation.\n3. C.\n4. D.');
for(const u of plans.flatMap(p=>p.updates)){assert.equal(index.resolve(u.ref).md_line,u.beforeText);assert.equal(index.resolve(u.ref).pbs,u.pbs);}
const gap=snapshot(['# Chapter','正文$^{5}$','# 注释','## Chapter','1. One. 2. Two. 4. Four.'].map(block));
assert.match(planContinuousNotes(gap,projectV2NoteMatch(gap).index.references)[0].reason,/至少到 5/);
const noStart=snapshot(['# Chapter','正文$^{5}$','# 注释','## Chapter','2. Two. 3. Three.'].map(block));
assert.match(planContinuousNotes(noStart,projectV2NoteMatch(noStart).index.references)[0].reason,/未找到行首注 1/);
const single=snapshot(['# Chapter','正文$^{1}$，正文$^{2}$。','# 注释','## Chapter','1. First. 2. Second.'].map(block));
const plan=planContinuousNotes(single,projectV2NoteMatch(single).index.references)[0];
const after=snapshot(['# Chapter','正文$^{1}$，正文$^{2}$。','# 注释','## Chapter',plan.updates[0].afterText].map(block));
assert.equal(projectV2NoteMatch(after).index.stats.matched,2);
assert.equal(planContinuousNotes(after,projectV2NoteMatch(after).index.references).length,0);
const converted=planV2NoteConversion(createV2NoteSession(),after);
assert.equal(converted.converted,2);assert.equal(converted.failures.length,0);
assert(converted.updates.some(u=>u.afterText.includes('[^1]')&&u.afterText.includes('[^2]')));
console.log('WP10A_DIRECT_PASS exact Latex refs; 4076; compact; continuation; ambiguity; gap; matching and conversion');
