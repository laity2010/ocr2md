/** V2 wiring ONLY to the actual V1 lab-ocr multi-lane PDF component.
 * All labels, lanes, PDF overlay DOM, iPad touch and drag are directly owned
 * by mountLabOcrPdf()/layoutPbsLabels from copied V1 files.
 */
import {mountLabOcrPdf} from './lab-ocr/pdf-viewer.js';
import {projectV2PDFEvidence,emptyLogicalIds} from './v2-pdf-evidence-adapter.js';
import {focusLogical} from './v2-pane-focus.js';
import {isSyntheticId} from './v2-legacy-block-id.js';
import './v2-pdf-viewer.css';

const PDF_URL='/labs/lab-ocr-v2/api/mineru-base/pdf?';
const $=selector=>document.querySelector(selector);
function notify(text,kind='info'){
  document.dispatchEvent(new CustomEvent('v2-pdf-status',{detail:{text,kind}}));
}
export function mountV2PDF(host,{toolbar}={}){
  toolbar??=host.closest('.ocr-detached-pdf-pane')?.querySelector('.ocr-detached-pdf-tools');
  if(!toolbar)throw Error('Frame PDF toolbar missing');
  let native=null,projection=null,workspace='',disposed=false,generation=0;
  let ready=false,selectedId=null,lastPdfPage=1,pendingMeasure=null,mappingReason='';
  const checkedPages=new Map();
  let mappingPhase='idle',mappingController=null,mappingControl=null,retryMapping=null,pendingFocus=null,mappingOptions={};
  const paintMapping=()=>{
    mappingControl?.remove();mappingControl=null;
    if(mappingPhase==='idle'||mappingPhase==='ready')return;
    const el=document.createElement(mappingPhase==='failed'&&retryMapping?'button':'span');
    el.className='v2-pdf-mapping-warning';el.style.whiteSpace='nowrap';el.style.flexShrink='0';
    if(mappingPhase==='loading'){
      el.textContent='映射加载中…';el.title='PDF 原文可阅读，映射完成后恢复联动';
      el.setAttribute('role','status');
    }else{
      el.textContent=retryMapping?'仅原文 · 重试映射':'仅原文';
      el.title='仅原文 · '+(mappingReason||'覆盖框映射不可用');
      if(retryMapping){el.type='button';el.onclick=()=>void retryMapping();}
    }
    mappingControl=el;toolbar.append(el);
  };
  let reparentRepaintTimer=null,recoveryViewport=null,sourceVersion=null;
  const source=()=>$('#workspace #editor')?.v2SourcePort;
  const clear=()=>{
    if(reparentRepaintTimer!==null){clearTimeout(reparentRepaintTimer);reparentRepaintTimer=null;}
    ++generation;checkedPages.clear();mappingReason='';recoveryViewport=null;sourceVersion=null;
    mappingController?.abort();mappingController=null;mappingControl=null;
    mappingPhase='idle';retryMapping=null;pendingFocus=null;mappingOptions={};
    pendingMeasure?.(false);pendingMeasure=null;
    const old=native;native=null;projection=null;workspace='';ready=false;selectedId=null;
    old?.dispose();
    toolbar.replaceChildren();
    host.replaceChildren();
  };
  // iPad Safari: V1 PDF.js must not compute page-width with a hidden,
  // 0px Dockview pane. Defer load, do not fork or modify the V1 zoom engine.
  const measurable=()=>new Promise(resolve=>{
    const scroller=host.querySelector('.lab-ocr-pdf-scroller');
    if(!scroller){resolve(false);return;}
    if(scroller.clientWidth>=80&&scroller.clientHeight>=50){resolve(true);return;}
    let observer;
    const finish=ok=>{
      observer?.disconnect();
      if(pendingMeasure===finish)pendingMeasure=null;
      resolve(ok);
    };
    pendingMeasure=finish;
    observer=new ResizeObserver(()=>{
      if(scroller.clientWidth>=80&&scroller.clientHeight>=50)finish(true);
    });
    observer.observe(scroller);
  });
  // Physical pages are owned by the PDF document. Never draw a multi-volume
  // bbox on an unverified page; compare aspect ratios (MinerU sizes may be scaled).
  const pageMatches=async page=>{
    if(!projection||!native)return false;
    if((projection.map.sourceVolumes?.length??0)<=1)return true;
    const expected=projection.map.pageSizes[page-1];
    if(!expected)return false;
    if(!checkedPages.has(page)){
      const viewer=native,stamp=generation;
      checkedPages.set(page,(async()=>{
        const actual=await viewer.getPageGeometry(page);
        if(stamp!==generation||viewer!==native||!actual)return false;
        const ok=Math.abs((expected[0]/expected[1])/(actual[0]/actual[1])-1)<=0.02;
        if(!ok)notify('第 '+page+' 页尺寸与 MinerU 来源不符，仅显示原文','warning');
        return ok;
      })());
    }
    return checkedPages.get(page);
  };
  const focusId=(id,reveal=true)=>{
    if(reveal&&Number.isSafeInteger(Number(id)))pendingFocus=Number(id);
    const row=projection?.byId.get(Number(id));
    if(!native||!ready||mappingPhase!=='ready')return false;
    if(!row){
      if(isSyntheticId(Number(id))){selectedId=null;native.clearFocus();}
      return false;
    }
    selectedId=row.logicalId;
    if(reveal)pendingFocus=null;
    return native.focusBlock({id:String(id),page:row.physicalPageIndex+1,reveal});
  };
  // V1 exposes a public visual-only API. V2 passes CURRENT CM6 empty IDs,
  // preserving the old PDF-map sourceEmpty snapshot and never refetching PDF.
  const syncTextEmpty=()=>{
    const port=source();
    if(!ready||!native||!port?.getState().loaded||port.getWorkspace()!==workspace)return false;
    const rows=port.getBlocks();
    if(rows.length!==projection?.map.logicalCount)return false;
    native.setEmptyMdBlocks(emptyLogicalIds(rows));
    return true;
  };
  // WP20: the SOURCE GUTTER logical ID is authoritative, not an old PDF
  // selection. Read V1 PDF.js at that exact logical ID's original bbox.
  // No PDF viewer focus/reveal, SQL, or original-file writes occur here.
  const getNativeTextForLogicalId=async logicalId=>{
    const id=Number(logicalId),port=source();
    if(!Number.isSafeInteger(id)||!ready||disposed||!native||!projection||
      !port?.getState().loaded||port.getWorkspace()!==workspace)return '';
    const row=projection.byId.get(id);
    if(!row||row.absorbedIntoBlockId!=null)return '';
    const page=row.physicalPageIndex+1;
    const size=projection.map.pageSizes[row.physicalPageIndex];
    const original=projection;
    if(!await pageMatches(page)||original!==projection)return '';
    const text=await native.readNativeTextInBox({page,bbox:row.bbox,pageSize:size});
    if(disposed||!ready||original!==projection||port.getWorkspace()!==workspace||
      !port.getBlocks().some(item=>item.logicalId===id))return '';
    return text;
  };
  const updateStructure=rows=>{
    if(!projection||!native||!Array.isArray(rows))return false;
    const byId=new Map(rows.map(r=>[r.logicalId,r]));
    if(byId.size!==rows.length||
      projection.map.unmappedLogicalIds?.some(id=>!isSyntheticId(id)&&!byId.has(id))||
      rows.some(r=>!projection.byId.has(r.logicalId)&&
        !projection.map.unmappedLogicalIds?.includes(r.logicalId)&&!isSyntheticId(r.logicalId)))
      throw Error('PDF 与 CM6 原始逻辑块身份不一致');
    const touched=new Set();
    const nextCovers=projection.map.covers.map(old=>{
      const row=byId.get(old.logicalId);
      if(!row)throw Error('PDF 原始逻辑块身份丢失');
      const pbs=`p${row.p}b${row.b}s${row.s}`;
      const parentId=row.parentId;
      if(old.pbs!==pbs||old.parentId!==parentId)
        touched.add(old.physicalPageIndex+1);
      return {...old,pbs,parentId,rootLogicalId:parentId??old.logicalId,
        logicalOrder:row.logicalOrder};
    });
    projection=projectV2PDFEvidence({...projection.map,covers:nextCovers,
      logicalCount:rows.length,
      unmappedLogicalIds:rows.filter(r=>!projection.byId.has(r.logicalId)).map(r=>r.logicalId),
      pbs:Object.fromEntries(rows.map(r=>[String(r.logicalId),`p${r.p}b${r.b}s${r.s}`]))});
    // V1 keeps its original PDF.js instance. Only re-fetch changed overlay
    // pages from this in-memory projection; geometry never comes from CM6.
    for(const page of touched)native.invalidateOverlayPage(page);
    if(selectedId!==null)focusId(selectedId,false);
    return true;
  };
  const failMapping=reason=>{
    projection=null;checkedPages.clear();mappingReason=String(reason||'覆盖框映射不可用');
    mappingPhase='failed';native?.setOverlays({level:'off'});paintMapping();
    notify('仅原文 · '+mappingReason,'warning');
    mappingOptions.onMappingChanged?.();
  };
  const activateMapping=()=>{
    if(!ready||!projection||!native)return false;
    if(projection.map.pageCount!==native.getPageCount()){
      failMapping('原 PDF 实际页数与 MinerU 归档页数不符');return false;
    }
    const port=source();
    if(port?.getState().loaded&&port.getWorkspace()===workspace){
      try{updateStructure(port.getStructureRows());}
      catch(error){failMapping(error.message);return false;}
    }
    mappingPhase='ready';mappingReason='';paintMapping();
    native.setOverlays({level:'block',loadPage:async(page,level)=>{
      const current=projection;
      if(!await pageMatches(page)||!projection||current.map.pageCount!==projection.map.pageCount)
        throw Error('第 '+page+' 页来源未核验，禁止覆盖框');
      return projection.page(page,level);
    }});
    syncTextEmpty();
    const id=pendingFocus??mappingOptions.getCurrentFocus?.();
    if(Number.isSafeInteger(id))focusId(id,!recoveryViewport);
    if(recoveryViewport){native.restoreViewport(recoveryViewport);recoveryViewport=null;}
    notify('V1 原版动态多轨 PBS · '+projection.map.pageCount+' 页 · '+projection.map.mappedCount+' 个逻辑框','ok');
    mappingOptions.onMappingChanged?.();
    return true;
  };
  const load=async (path,evidence,reason='',force=false,options={},recovery=null)=>{
    if(disposed||!path)return false;
    if(native&&workspace===path&&!force)return ready;
    clear();
    const stamp=generation;
    mappingOptions=options;recoveryViewport=recovery?.viewport??null;
    let contentChanged=Boolean(recovery?.blocked);
    let data=null;mappingReason=reason;
    if(evidence)try{data=projectV2PDFEvidence(evidence);}catch(error){mappingReason=error.message;}
    const viewer=mountLabOcrPdf({
      surface:host,toolbar,onStatus:notify,pdfUrlPrefix:PDF_URL,
      onLoadFailure:()=>{if(stamp===generation)ready=false;},
      onPrepared:version=>{
        sourceVersion=version;
        if(contentChanged||recovery?.version&&recovery.version!==version){
          contentChanged=true;mappingController?.abort();retryMapping=null;
          failMapping('PDF 原件内容已变化，旧映射停用；请核对原件与 MinerU 来源');
        }
      },
      onVersionConflict:()=>{
        if(stamp!==generation||disposed)return false;
        if(recovery?.attempt){recoveryViewport=viewer.getViewportState();return false;}
        const resume={version:sourceVersion,viewport:viewer.getViewportState(),attempt:1,blocked:contentChanged};
        const map=contentChanged?null:projection?.map??evidence;
        notify('PDF 版本冲突，正在独立恢复当前页…','warning');
        queueMicrotask(()=>{if(stamp===generation&&!disposed)void load(path,map,mappingReason,true,options,resume).catch(()=>{});});
        return true;
      },
      onRetry:()=>{if(stamp===generation&&!disposed)void load(path,contentChanged?null:projection?.map??evidence,mappingReason,true,options,
        {version:sourceVersion,viewport:recoveryViewport??viewer.getViewportState(),attempt:0,blocked:contentChanged}).catch(()=>{});},
    });
    native=viewer;projection=data;workspace=path;
    // On Frame toolbar zoom changes PDF.js can replace a cached page without
    // firing pagerendered for that exact page. Request the EXISTING V1
    // repaintOverlayPage() public API; do not recreate PBS DOM or lane math.
    toolbar.querySelector('.lab-ocr-pdf-scale')?.addEventListener('change',()=>{
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(!disposed&&generation===stamp&&projection) viewer.repaintOverlayPage(lastPdfPage);
      }));
    });
    viewer.setOverlays({
      level:'off',allowSpan:false,blockGroups:['para_blocks'],
      loadPage:null,
      onPageChange:page=>{lastPdfPage=page;},
      onBlockSelect:({blockId})=>{
        const id=Number(blockId);
        selectedId=id;pendingFocus=null;
        const row=source()?.getIntervals().find(item=>item.logicalId===id);
        if(row)focusLogical(row,'pdf');
      },
      // V1 PDF owns native getTextContent() + exact bbox availability. V2
      // only maps the chosen logical ID to its single-line CM6 MD Block.
      onExtractText:({blockId,text})=>{
        const port=source(),id=Number(blockId);
        if(!port?.getState().loaded||port.getWorkspace()!==workspace||
          !projection?.byId.has(id)||selectedId!==id)
          throw Error('当前高亮 PDF 逻辑块或已授权源码未就绪');
        const count=port.insertPdfText({blockId:id,text});
        const label=projection.byId.get(id)?.pbs??String(id);
        notify(`PDF · 已提取 ${label} 原生文字层 ${count} 字符到 CM6；可撤销`, 'ok');
      },
      onBlockDragIntent:async intent=>{
        const port=source();
        if(!port?.getState().loaded||port.getWorkspace()!==workspace)
          throw Error('CM6 工作目录未就绪');
        const result=port.applyDrag(intent);
        const row=port.getIntervals().find(item=>item.logicalId===intent.sourceBlockId);
        if(row)focusLogical(row,'pdf');
        if(result.unchanged){
          notify('Block 手势 · 已在目标位置，结构与 SQL 均无需修改');
          return true;
        }
        notify(`Block 手势 · 已调整 ${result.changed.length} 行 · CM6 已更新，等待空闲写入 SQL`,'ok');
        return true;
      },
    });
    if(contentChanged)failMapping('PDF 原件内容已变化，旧映射停用；请核对原件与 MinerU 来源');
    else if(typeof options.requestMapping==='function'){
      retryMapping=async()=>{
        if(disposed||stamp!==generation||mappingPhase==='loading'&&mappingController)return false;
        const controller=new AbortController();mappingController=controller;
        mappingPhase='loading';mappingReason='';paintMapping();
        try{
          const map=await options.requestMapping(controller.signal);
          if(disposed||stamp!==generation||controller.signal.aborted||contentChanged)return false;
          projection=projectV2PDFEvidence(map);checkedPages.clear();
          return ready?activateMapping():true;
        }catch(error){
          if(!disposed&&stamp===generation&&!controller.signal.aborted)
            failMapping(error.name==='AbortError'?'PDF 映射读取超时':error.message);
          return false;
        }finally{
          if(mappingController===controller)mappingController=null;
        }
      };
      if(!projection)void retryMapping();
      else{mappingPhase='loading';paintMapping();}
    }else if(projection){mappingPhase='loading';paintMapping();}
    else failMapping(mappingReason);
    if(!await measurable()||disposed||stamp!==generation)return false;
    const url=PDF_URL+new URLSearchParams({workspace:path});
    const result=await viewer.loadPdf(url);
    if(disposed||stamp!==generation)return false;
    ready=Boolean(result);
    if(!ready)return false;
    if(projection)activateMapping();
    else if(recoveryViewport)viewer.restoreViewport(recoveryViewport);
    return ready;
  };
  const onFocus=event=>{
    if(event.detail?.origin==='pdf')return;
    const id=event.detail?.logicalId;
    if(Number.isSafeInteger(id)&&(id!==selectedId||mappingPhase!=='ready'))focusId(id,true);
  };
  const onSession=event=>{
    if(event.detail?.kind==='clear')clear();
    if(event.detail?.book!==workspace)return;
    if(event.detail?.kind==='structure')updateStructure(source()?.getStructureRows());
    if(event.detail?.kind==='load'&&projection){
      try{updateStructure(source()?.getStructureRows());}
      catch(error){
        // A changed identity must not reuse unverified geometry. Keep the
        // PDF itself and fail closed on the coverage projection.
        failMapping(error.message);
      }
    }
    if(['load','edit','structure','saved'].includes(event.detail?.kind))syncTextEmpty();
  };
  document.addEventListener('v2-sync-focus',onFocus);
  document.addEventListener('v2-cm-session',onSession);
  const state=()=>({
    loaded:ready,workspace,pageCount:native?.getPageCount()||projection?.map.pageCount||0,
    mappingReady:ready&&mappingPhase==='ready'&&!!projection,mappingReason,mappingPhase,
    mappedCount:projection?.map.mappedCount||0,
    selectedId,
    fitPending:!!native&&!ready,
    scrollerWidth:host.querySelector('.lab-ocr-pdf-scroller')?.clientWidth||0,
    currentPage:lastPdfPage,
    renderingOwner:'V1 lab-ocr mountLabOcrPdf',
    scale:(host.querySelector('.page[data-page-number="1"]')?.clientWidth||0)/
      (projection?.map.pageSizes[0]?.[0]||1)||null,
  });
  const port=Object.freeze({
    load,clear,getState:state,
    getCovers:()=>projection?.map.covers||[],
    getV1Preview:()=>native,
    focusId,updateStructure,syncTextEmpty,getNativeTextForLogicalId,
    setBreakPair(pair){
      if(!native)return false;
      if(!pair?.length)return native.setReviewPair(null);
      const targets=pair.map(r=>{const cover=projection?.byId.get(r.blockId);
        return cover?{side:r.side,blockId:r.blockId,page:cover.physicalPageIndex+1}:null;});
      return native.setReviewPair(targets.every(Boolean)?targets:null);
    },
    getFormulaBlocks:()=>projection?.map.formulaBlocks||[],
    renderFormulaCrop:async target=>await pageMatches(target?.page)?native?.renderFormulaCrop(target)??null:null,
    setFormulaHighlights:rows=>native?.setFormulaHighlights(rows)??0,
    clearFormulaFocus:()=>{
      if(native&&selectedId!=null)return focusId(selectedId,false);
      return false;
    },
    focusFormula:row=>{
      if(!native||!projection?.byId.has(row.block_id)||!row.pdf_bbox)return false;
      selectedId=row.block_id;
      return native.focusFormula({id:String(row.block_id),page:row.page,bbox:row.pdf_bbox,
        kind:row.kind==='独立'?'display':'inline'});
    },
  });
  host.v2PDFPort=port;
  return {
    layout(){
      native?.relayout();
      // PDF.js may replace WebKit's cached page DOM when the existing
      // V1 viewer is reparented between Frame panes without pagerendered.
      // Re-apply the EXISTING V1 overlay renderer after the new layout,
      // rather than making another PBS/rail implementation or refetching.
      const stamp=generation;
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(!disposed&&stamp===generation&&ready&&native){
          native.relayout();
          if(!projection)return;
          native.repaintOverlayPage(lastPdfPage);
          // WebKit may replace a rendered PDF.js page AFTER the two RAFs
          // when the same viewer DOM moves between split/unsplit panes.
          // Recover via V1's own public repaint API only if its labels are
          // actually absent after geometry settles; never fork PBS drawing.
          if(reparentRepaintTimer!==null)clearTimeout(reparentRepaintTimer);
          reparentRepaintTimer=setTimeout(()=>{
            reparentRepaintTimer=null;
            if(disposed||stamp!==generation||!ready||!native)return;
            const page=host.querySelector(`.page[data-page-number="${lastPdfPage}"]`);
            if(page?.clientWidth>=80&&!page.querySelector('.lab-ocr-pdf-pbs-tag'))
              native.repaintOverlayPage(lastPdfPage);
          },500);
        }
      }));
    },
    dispose(){disposed=true;
      document.removeEventListener('v2-sync-focus',onFocus);
      document.removeEventListener('v2-cm-session',onSession);
      clear();delete host.v2PDFPort;
    },
  };
}
