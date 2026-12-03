/** OCR2MD public AG table browser, extracted from the verified V2 Frame
 * mount and v2BaseGridPort. This module owns only display; callers own data,
 * table identity, column policy and any row-click business action.
 * No SQL, filesystem, navigation, private state, or cross-state network calls.
 */
import {AllCommunityModule,ModuleRegistry,createGrid,themeQuartz} from 'ag-grid-community';
import '../outline-grid.css';
import '../ag-enum-filter-shared.css';
export {EnumCheckboxFilter} from '../enum-checkbox-filter.js';
ModuleRegistry.registerModules([AllCommunityModule]);
const agTheme=themeQuartz.withParams({accentColor:'#569d79',backgroundColor:'#2f383e',
  foregroundColor:'#d3c6aa',headerBackgroundColor:'#272f34',headerTextColor:'#d3c6aa',
  borderColor:'#525c62',fontFamily:'"OCR2MD Sarasa",monospace',fontSize:13,spacing:3});
export function mountAGTableBrowser(host,{columns=[],rows=[],getRowId,rowClassRules}={}){
  const grid=createGrid(host,{theme:agTheme,headerHeight:33,rowHeight:35,
    suppressNoRowsOverlay:true,overlayNoRowsTemplate:' ',
    defaultColDef:{resizable:true,sortable:false,suppressMovable:true},
    columnDefs:columns,rowData:rows,...(getRowId?{getRowId}:{})});
  grid.setGridOption('rowSelection',{mode:'singleRow',checkboxes:false,enableClickSelection:false});if(rowClassRules)grid.setGridOption('rowClassRules',rowClassRules);
  const manualWidths=new Map();
  let liveTable='';
  grid.addEventListener('columnResized',e=>{if(e.finished&&(e.source==='uiColumnResized'||e.source==='autosizeColumns')&&e.column)manualWidths.set(liveTable+':'+e.column.getColId(),e.column.getActualWidth());});
  const port=Object.freeze({setColumns:(cols,table)=>{liveTable=table;grid.setGridOption('columnDefs',cols);const keep=cols.filter(c=>manualWidths.has(table+':'+c.field)).map(c=>({key:c.field,newWidth:manualWidths.get(table+':'+c.field)}));if(keep.length)grid.setColumnWidths(keep,'api');},
    fitColumns:widths=>{const current=new Map(grid.getColumnState().map(c=>[c.colId,c.width]));const changes=Object.entries(widths).filter(([key,width])=>!manualWidths.has(liveTable+':'+key)&&current.has(key)&&Math.abs(current.get(key)-width)>1).map(([key,width])=>({key,newWidth:width}));if(changes.length)grid.setColumnWidths(changes,'api');},
    getColumnState:()=>grid.getColumnState(),
    setRowHeight:height=>{if(grid.getGridOption('rowHeight')!==height){grid.setGridOption('rowHeight',height);grid.resetRowHeights();}},
    setRows:(rows,{preserveViewport=false}={})=>{
      // Optional caller policy for a data refresh, not a navigation.
      // AG owns its viewport and virtualization; retain the default for
      // every other caller/table and avoid DOM scroll restoration.
      if(grid.getGridOption('suppressScrollOnNewData')!==preserveViewport)
        grid.setGridOption('suppressScrollOnNewData',preserveViewport);
      grid.setGridOption('rowData',rows);
    },
    getColumns:()=>grid.getColumnDefs(),
    getFilterModel:()=>grid.getFilterModel(),
    setFilterModel:model=>grid.setFilterModel(model),
    getDisplayedRows:()=>{const rows=[];for(let i=0;i<grid.getDisplayedRowCount();i++)rows.push(grid.getDisplayedRowAtIndex(i)?.data);return rows;},
    onRowClicked:handler=>{grid.addEventListener('rowClicked',handler);return ()=>grid.removeEventListener('rowClicked',handler);},
    focusRow:(field,id)=>{let target=null;if(id!=null)grid.forEachNode(node=>{if(!target&&node.data?.[field]===id)target=node;});if(!target){if(grid.getSelectedNodes().length)grid.deselectAll();return false;}if(!target.isSelected())target.setSelected(true,true);if(target.rowIndex==null)return false;grid.ensureIndexVisible(target.rowIndex,'auto');return true;}});
  return Object.freeze({port,dispose(){grid.destroy();},layout:()=>{}});
}
