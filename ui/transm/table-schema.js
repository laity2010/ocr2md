/** transm-only column and identity registration. All grid behavior belongs to
 * the public V2 AG browser, imported unchanged from its accepted Git release.
 */
import {EnumCheckboxFilter} from '../shared/ag-table-browser.js';
const filter={filter:EnumCheckboxFilter,suppressHeaderMenuButton:true,suppressHeaderFilterButton:false};
export const transmTable=Object.freeze({
 name:'transm',
 getRowId:({data:r})=>JSON.stringify([r.source_line,r.sentence_index,r.fingerprint,r.AI_ID,r.target_language]),
 columns:[
  {field:'source_line',pinned:'left',width:116},
  {field:'sentence_index',width:145},
  {field:'type',width:150,...filter},
  {field:'level',width:90,...filter},
  {field:'pbs',width:145,...filter},
  {field:'line_type',width:135,...filter},
  {field:'title_level',width:130,...filter},
  {field:'AI_ID',width:110,...filter},
  {field:'adopted_corrected',width:175,...filter},
  {field:'adopted_translated',width:180,...filter},
  {field:'corrected',width:390,tooltipField:'corrected',cellStyle:{whiteSpace:'pre'}},
  {field:'translated',width:390,tooltipField:'translated',cellStyle:{whiteSpace:'pre'}},
  {field:'target_language',width:150,...filter},
  {field:'fingerprint',width:260,tooltipField:'fingerprint'},
  {field:'task_id',width:260,tooltipField:'task_id'},
  {field:'result_sha256',width:260,tooltipField:'result_sha256'},
  {field:'stale',headerName:'状态（派生）',width:135,valueGetter:({data})=>data?.stale?'旧指纹':'当前',...filter}
 ].map(c=>({headerName:c.field,editable:false,sortable:true,...c}))
});
