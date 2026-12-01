import test from 'node:test';
import assert from 'node:assert/strict';
import {sqlColumns,sqlRowKey} from '../ui/transm/sql-grid.js';
import {EnumCheckboxFilter} from '../ui/enum-checkbox-filter.js';
test('all physical fields, actual joint identity, original categorical filter',()=>{
 const fields=['source_line','sentence_index','fingerprint','AI_ID','target_language','corrected','translated','task_id','result_sha256','adopted_corrected','adopted_translated'];
 assert.deepEqual(sqlColumns.filter(c=>c.field!=='stale').map(c=>c.field).sort(),fields.sort());
 const row={source_line:1,sentence_index:0,fingerprint:'old',AI_ID:'gpt',target_language:'zh-CN'};
 for(const patch of [{source_line:2},{sentence_index:1},{fingerprint:'new'},{AI_ID:'muse'},{target_language:'en'}])assert.notEqual(sqlRowKey(row),sqlRowKey({...row,...patch}));
 assert.equal(sqlRowKey(row),sqlRowKey({...row,adopted_corrected:1}));
 for(const field of ['AI_ID','adopted_corrected','adopted_translated','target_language','stale']){
  const c=sqlColumns.find(x=>x.field===field);
  assert.equal(c.filter,EnumCheckboxFilter);assert.equal(c.suppressHeaderFilterButton,false);
 }
});
