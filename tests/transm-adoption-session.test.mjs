import test from 'node:test';
import assert from 'node:assert/strict';
import {createComparison} from '../ui/translation/comparison.js';
import {createAdoptionSession} from '../ui/translation/adoption-session.js';
const src=(source_line,sentence_index,raw,translatable=true)=>({source_line,sentence_index,raw,translatable,protected:[]});
const a=(source_line,sentence_index,AI_ID,corrected,stale=false)=>({source_line,sentence_index,AI_ID,corrected,stale});
test('final projection shares sentence rules, keeps original gutters and stable dispute set',()=>{
 const v=createComparison([src(1,0,'Heding.\n'),src(2,0,'Bad. '),src(2,1,'Oops.\n\n'),src(3,0,'# Untouched\n',false),src(4,0,'Later.\n')],[
  a(1,0,'gpt','Heading.\n'),a(1,0,'muse','Heading.\n'),
  a(2,0,'gpt','Good. '),a(2,0,'muse','Fine. '),a(2,1,'gpt','Fixed.\n\n'),
  a(4,0,'gpt','Last.\n'),a(4,0,'muse','Later.\n')]);
 const s=createAdoptionSession(v);
 assert.deepEqual(s.project(false).lines.map(l=>l.id),[2,4]);
 assert.equal(s.project(true).text,'Heading.\nBad. Oops.\n\n# Untouched\nLater.\n');
 assert.deepEqual(s.state(1,'gpt'),{enabled:false,checked:false,indeterminate:false});
 assert.equal(s.adopt(2,'gpt',true),true);
 assert.equal(s.project(false).text,'Good. Fixed.\n\nLater.\n');
 assert.equal(s.state(2,'gpt').checked,true);assert.equal(s.state(2,'muse').checked,false);
 assert.deepEqual(s.project(false).numbers,[2,3,5]);
 assert.equal(s.project(false).at('Good. Fixed.\n\n'.length).id,4);
 assert.equal(s.adopt(4,'gpt',true),true);
 assert.equal(s.adopt(2,'muse',true),true);
 assert.equal(s.project(true).text,'Heading.\nFine. Oops.\n\n# Untouched\nLast.\n');
 assert.equal(s.state(2,'gpt').checked,false);assert.equal(s.state(2,'muse').checked,true);
 assert.equal(s.adopt(2,'muse',false),true);
 assert.equal(s.finalOutput().text,'Heading.\nBad. Oops.\n\n# Untouched\nLast.\n');
 assert.equal(s.project(true).text,s.finalOutput().text);
 assert.equal(createAdoptionSession(v).project(true).text,'Heading.\nBad. Oops.\n\n# Untouched\nLater.\n');
 assert.equal(s.adopt(3,'gpt',true),false);
 assert.equal(s.adopt(1,'gpt',true),false);
 assert.equal(s.adopt(2,'missing',true),false);
 assert.equal(v.project(true).text,'Heding.\nBad. Oops.\n\n# Untouched\nLater.\n');
});
