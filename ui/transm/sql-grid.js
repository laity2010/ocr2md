// Read-only AG projection of the verified transm/load snapshot.
// Reuse the original transm grid's theme, joint row identity and the
// existing V1 checkbox filter; no table, write port or second data owner.
import {AllCommunityModule,ModuleRegistry,createGrid,themeQuartz} from 'ag-grid-community';
import {EnumCheckboxFilter} from '../enum-checkbox-filter.js';
ModuleRegistry.registerModules([AllCommunityModule]);
const theme=themeQuartz.withParams({accentColor:'#569d79',selectedRowBackgroundColor:'rgba(235,163,82,.18)',backgroundColor:'#2f383e',
 foregroundColor:'#d3c6aa',headerBackgroundColor:'#272f34',headerTextColor:'#d3c6aa',
 borderColor:'#525c62',fontFamily:'"OCR2MD Sarasa",monospace',fontSize:13,spacing:3});
const categorical={filter:EnumCheckboxFilter,suppressHeaderMenuButton:true,suppressHeaderFilterButton:false};
export const sqlRowKey=r=>JSON.stringify([r.source_line,r.sentence_index,r.fingerprint,r.AI_ID,r.target_language]);
export const sqlColumns=[
 {field:'source_line',headerName:'source_line',pinned:'left',width:122},
 {field:'sentence_index',width:145},
 {field:'AI_ID',width:112,...categorical},
 {field:'adopted_corrected',width:175,...categorical},
 {field:'adopted_translated',width:180,...categorical},
 {field:'corrected',width:400,tooltipField:'corrected',cellStyle:{whiteSpace:'pre'}},
 {field:'translated',width:400,tooltipField:'translated',cellStyle:{whiteSpace:'pre'}},
 {field:'target_language',width:150,...categorical},
 {field:'fingerprint',width:260,tooltipField:'fingerprint'},
 {field:'task_id',width:260,tooltipField:'task_id'},
 {field:'result_sha256',width:260,tooltipField:'result_sha256'},
 {field:'stale',headerName:'状态（派生）',width:135,valueGetter:({data})=>data?.stale?'旧指纹':'当前',...categorical}
];
export function mountSqlGrid(host,rows){
 const grid=createGrid(host,{theme,columnDefs:sqlColumns,rowData:rows,headerHeight:33,rowHeight:35,
  defaultColDef:{editable:false,resizable:true,sortable:true,suppressMovable:true},
  getRowId:({data})=>sqlRowKey(data),enableCellTextSelection:true,ensureDomOrder:true,
  overlayNoRowsTemplate:'<span>transm 表暂无数据行</span>'});
 return Object.freeze({setRows(next){grid.setGridOption('rowData',next);},dispose(){grid.destroy();}});
}
