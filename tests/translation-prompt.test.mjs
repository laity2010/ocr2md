import assert from 'node:assert/strict';
import test from 'node:test';
import {createPromptStorage,DEFAULT_PROMPT,PROMPT_KEY,createPromptParameters,copyPromptText} from '../ui/translation/prompt-document.js';
import {historicalPromptBodies} from './translation-prompt-history-fixture.mjs';
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};};
test('default contract and explicit local save preserve exact text',()=>{
 const storage=memory(),port=createPromptStorage(storage),first=port.read();
 assert.equal(first.stored,null);assert.equal(first.text,DEFAULT_PROMPT);
 for(const required of ['MDLine','Sentence','AI_ID','corrected','translated','target_language','source_line','sentence_index','保护占位符','不得重新分句'])assert(first.text.includes(required));
 assert.equal(storage.getItem(PROMPT_KEY),null);
 const text='任务书 😀\n\n';
 assert.deepEqual(port.save(text,first.stored),{text,stored:text});
 assert.equal(createPromptStorage(storage).read().text,text);
 assert.equal(port.save('',text).text,'');
 assert.equal(port.read().text,'');
});
test('stale draft never overwrites a more recent saved prompt; failures are explicit',()=>{
 const storage=memory(),a=createPromptStorage(storage),b=createPromptStorage(storage);
 const old=a.read();b.save('newer',null);
 assert.throws(()=>a.save('old editor',old.stored),/其他页面/);
 assert.equal(a.read().text,'newer');
 assert.throws(()=>a.save(null,'newer'),/文本/);
 assert.throws(()=>createPromptStorage({getItem:()=>null,setItem:()=>{throw Error('quota');}}).save('x',null),/quota/);
});


test('runtime parameter values follow the current export; no claim of filesystem writes',()=>{
 const a={text:JSON.stringify({schema:'ocr2md-trans/v1',task_id:'T1',source_sha256:'S1',sentence_sha256:'Q1',target_language:'zh-CN'}),count:7};
 const b={text:JSON.stringify({schema:'ocr2md-trans/v1',task_id:'T2',source_sha256:'S2',sentence_sha256:'Q2',target_language:'ja'}),count:9};
 const first=createPromptParameters(a,'/books/中文 A/');
 assert(first.includes('不可执行'));assert(first.includes('input_json: ""'));assert(first.includes('output_directory: ""'));assert(first.includes('result_filename: "AI_ID.json"'));assert(!first.includes('result_json:'));
 assert(first.includes('target_language: "zh-CN"'));assert(first.includes('task_id: "T1"'));assert(first.includes('sentence_count: 7'));assert.equal(createPromptParameters(a,'/books/中文 A/',true),first);
 const next=createPromptParameters(b,'/books/B');
 assert(next.includes('target_language: "ja"'));assert(next.includes('task_id: "T2"'));assert(!next.includes('T1'));assert(!next.includes('中文 A'));
 const empty=createPromptParameters(null,'');assert(empty.includes('尚无有效译句表'));assert(empty.includes('input_json: ""'));assert(empty.includes('output_directory: ""'));assert(!empty.includes('task_id:'));
 const storage=memory(),port=createPromptStorage(storage);port.save('用户自定义任务书',null);
 createPromptParameters(a,'/books/A');assert.equal(port.read().text,'用户自定义任务书');
});


test('copy full live prompt exactly; missing or rejected clipboard fails explicitly',async()=>{
 const text='未保存正文 😀\n\n- input_json: "/book/trans/sentences.json"\n';
 let copied=null;await copyPromptText(text,{writeText(value){copied=value;return Promise.resolve();}});
 assert.equal(copied,text);
 await assert.rejects(copyPromptText(text,{}),/剪贴板不可用/);
 await assert.rejects(copyPromptText(text,{writeText(){return Promise.reject(Error('denied'));}}),/denied/);
 await assert.rejects(copyPromptText('',{writeText(){throw Error('must not write');}}),/没有可复制/);
});


test('Drive exchange comes only from global settings, with task identity from current export and honest unverified status',()=>{
 const a={text:JSON.stringify({schema:'ocr2md-trans/v1',task_id:'A',source_sha256:'S',sentence_sha256:'Q',target_language:'zh-CN'}),count:7};
 const exchange={input:'https://drive.google.com/file/d/testInput/view?usp=drivesdk',directory:'https://drive.google.com/drive/folders/testParent?usp=sharing'};
 const current=createPromptParameters({...a,exchange},'/books/A',false);
 assert(current.includes(exchange.input));assert(current.includes(exchange.directory));assert(current.includes('result_filename: "AI_ID.json"'));assert(current.includes('Google Drive'));assert(!current.includes('/books/A/trans'));assert(current.includes('尚未核验 Drive 文件内容'));
 assert.equal(createPromptParameters({...a,exchange},'/books/A',true),current);
 const next=createPromptParameters({...a,exchange,text:a.text.replace('"A"','"B"')},'/books/B');
 assert(next.includes(exchange.input));assert(next.includes('task_id: "B"'));assert(!next.includes('task_id: "A"'));
 for(const bad of [{input:''},{directory:''},{input:'https://evil.example/file/d/test/view'},{input:'https://drive.google.com@evil.example/file/d/test/view'},{directory:'https://drive.google.com/file/d/test/view'}]){
   const blocked=createPromptParameters({...a,exchange:{...exchange,...bad}},'/books/A');
   assert(blocked.includes('不可执行'));assert(blocked.includes('input_json: '+JSON.stringify(Object.hasOwn(bad,'input')?'':exchange.input)));assert(blocked.includes('output_directory: '+JSON.stringify(Object.hasOwn(bad,'directory')?'':exchange.directory)));assert(blocked.includes('result_filename: "AI_ID.json"'));assert(!blocked.includes('result_json:'));
 }
 assert.equal(createPromptParameters({...a,exchange:{...exchange,mode:'本机'}},'/books/A'),current);
 assert(!createPromptParameters({...a,driveHandoff:{input_json:exchange.input,output_directory:exchange.directory,task_id:'A'}},'/books/A').includes(exchange.input));
 assert(!DEFAULT_PROMPT.includes('本机任务'));assert(!DEFAULT_PROMPT.includes('result_json'));assert(DEFAULT_PROMPT.includes('output_directory'));assert(DEFAULT_PROMPT.includes('results'));assert(DEFAULT_PROMPT.includes('不得读取或参考其他 AI'));
});

test('all shipped historical default prompts migrate on read, never overwrite customised body',()=>{
 for(const old of Object.values(historicalPromptBodies)){
   for(const body of [old,old.replace(/\n/g,'\r\n'),old.trimEnd()]){
     const storage=memory();storage.setItem(PROMPT_KEY,body);const port=createPromptStorage(storage);
     assert.deepEqual(port.read(),{stored:body,text:DEFAULT_PROMPT});
     assert.equal(storage.getItem(PROMPT_KEY),body);
   }
   const custom=old+'\n自定义校译约定：专有术语保留。\n';
   const storage=memory();storage.setItem(PROMPT_KEY,custom);
   assert.equal(createPromptStorage(storage).read().text,custom);
 }
 assert(DEFAULT_PROMPT.includes('input_status 为不可执行时'));
});
