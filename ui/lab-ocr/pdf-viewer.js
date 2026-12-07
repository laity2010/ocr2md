/** Lab OCR PDF view: no CMD, MinerU or SQLite coupling.
 * Consumes opaque caller-provided block IDs, PBS display labels and geometry.
 * Public loader: loadPdf(authorized URL). The view owns PDF.js lifetime.
 */
import {getDocument,GlobalWorkerOptions} from 'pdfjs-dist/build/pdf.mjs';
import {EventBus,PDFViewer,RenderingStates} from 'pdfjs-dist/web/pdf_viewer.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import {layoutPbsLabels} from './pbs-label-layout.js';
import {pdfTextInBox} from './pdf-text-region.js';
import {indexBlockParents,blockHighlight} from './pbs-family.js';
import {pickBlockDropTarget,blockDropZone} from './pdf-block-drop.js';
import {clientToOverlayPoint,positionFixedOverlayAt,
  blockRevealScrollDelta} from './pdf-gesture-viewport.js';
import './pdf-viewer.css';
GlobalWorkerOptions.workerSrc=workerUrl;

const zoomLevels=Object.freeze([25,50,75,100,125,150,200,300,400]);

export function mountLabOcrPdf({surface,toolbar,onStatus=()=>{},pdfUrlPrefix='/labs/lab-ocr/api/ocr/pdf?',onLoadFailure=()=>{},onRetry=null,onPrepared=()=>{},onVersionConflict=null}){
  if(!surface||!toolbar||surface.querySelector('.lab-ocr-pdf-root'))
    throw Error('PDF 窗口不存在或已经挂载');
  const controls=document.createElement('div');controls.className='lab-ocr-pdf-controls';
  controls.setAttribute('role','toolbar');controls.setAttribute('aria-label','PDF 页码与缩放');
  const pageLabel=document.createElement('label');pageLabel.className='lab-ocr-pdf-page-label';
  pageLabel.textContent='页';
  const pageInput=document.createElement('input');pageInput.type='number';pageInput.min='1';
  pageInput.value='1';pageInput.className='lab-ocr-pdf-page';pageInput.setAttribute('aria-label','PDF 当前页');
  const count=document.createElement('span');count.className='lab-ocr-pdf-count';count.textContent='/ —';
  pageLabel.append(pageInput,count);
  const zoomSelect=document.createElement('select');zoomSelect.className='lab-ocr-pdf-scale';
  zoomSelect.setAttribute('aria-label','PDF 缩放');
  zoomSelect.add(new Option('适宽','page-width'));
  for(const level of zoomLevels)zoomSelect.add(new Option(level+'%',String(level)));
  zoomSelect.value='page-width';
  const extract=document.createElement('button');extract.type='button';
  extract.className='lab-ocr-pdf-extract-text';
  extract.textContent='提取文本';
  extract.setAttribute('aria-label','提取文本');
  extract.title='选择 PDF 覆盖框；框内有原文 PDF 文本层时可提取';
  extract.disabled=true;
  controls.append(pageLabel,zoomSelect,extract);
  toolbar.replaceChildren(controls);
  surface.dataset.pdfTheme='dark';surface.classList.add('lab-ocr-pdf-surface');
  const root=document.createElement('div');root.className='lab-ocr-pdf-root';
  const scroller=document.createElement('div');scroller.className='lab-ocr-pdf-scroller pdfViewerContainer';
  scroller.tabIndex=0;scroller.setAttribute('aria-label','PDF 连续页面');
  const pages=document.createElement('div');pages.className='pdfViewer';scroller.append(pages);
  const placeholder=document.createElement('div');placeholder.className='lab-ocr-pdf-placeholder';
  placeholder.textContent='请在全局设置中选择包含 pdf/ 的书籍资料目录';
  root.append(scroller,placeholder);surface.replaceChildren(root);
  const bus=new EventBus();
  const viewer=new PDFViewer({container:scroller,viewer:pages,eventBus:bus,
    maxCanvasPixels:/(iPad|iPhone|iPod)/i.test(navigator.userAgent)?1_500_000:6_000_000,
    textLayerMode:1,annotationMode:0});
  let disposed=false,ready=false,source=null,loading=null,task=null,pdf=null,revision=0;
  let resolvePaint=null,conflictSent=false,versionProbeTimer=null,pinnedUrl=null;
  const conflictError=error=>error?.status===409||/\b(?:response|HTTP)\s*\(?409\b/i.test(String(error?.message??error));
  function reportConflict(error){
    if(!onVersionConflict||disposed||!conflictError(error))return false;
    if(conflictSent)return true;
    conflictSent=true;
    const handled=onVersionConflict(error);
    if(!handled){void showLoadFailure(error,revision);}
    return true;
  }
  function cancelVersionProbe(){clearTimeout(versionProbeTimer);versionProbeTimer=null;}
  function watchPageVersion(){
    if(!onVersionConflict||!ready||!pdf||!pinnedUrl)return;
    cancelVersionProbe();
    const doc=pdf,page=viewer.currentPageNumber,token=revision;
    if(viewer.getPageView(page-1)?.renderingState===RenderingStates.FINISHED)return;
    // The official Viewer may catch getPage rejection internally. Observe
    // the same public PDFDocumentProxy promise, and probe a stalled page
    // only, never healthy navigation or individual byte ranges.
    void doc.getPage(page).catch(error=>{
      if(!disposed&&doc===pdf&&token===revision)reportConflict(error);
    });
    const url=pinnedUrl;
    versionProbeTimer=setTimeout(async()=>{
      if(disposed||doc!==pdf||token!==revision||viewer.currentPageNumber!==page)return;
      try{
        const response=await fetch(url,{method:'HEAD',cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!disposed&&doc===pdf&&token===revision&&response.status===409)reportConflict(Error('PDF HTTP 409'));
      }catch{}
    },4000);
  }
  // Public setOverlays({level,loadPage,blockGroups,onBlockSelect}) + focusBlock.
  // The caller owns SQL/JSON; the viewer sees only geometry, public display
  // labels and stable IDs, never a database schema, raw source or disk path.
  let overlayLevel='off',loadOverlayPage=null,overlayRevision=0,blockGroups=null,allowSpan=true;
  let onBlockSelect=null,onBlockDragIntent=null,projectPage=null,onPageChange=null,
    onExtractText=null,extracting=false,selectedPage=null,
    selectedBlockId=null,focusRequest=null,formulaFocus=null,allFormulaHighlights=[],reviewPair=[],mdEmptyBlockIds=new Set();
  // Text authority: PDF.js getTextContent() from the original PDF page.
  // No MinerU block_json and no editable CM lines participate in availability.
  const nativePageTexts=new Map(),nativeBoxTexts=new Map(),nativeBoxPending=new Set();
  // A small, scoped cache for rendered PDF source formula crops. Source
  // image bytes stay in memory only and never become an editable authority.
  const formulaCrops=new Map();
  const selectedBox=()=>{
    if(!ready||!pdf||overlayLevel!=='block'||selectedPage==null||
       selectedBlockId==null||typeof onExtractText!=='function')return null;
    const source=overlayCache.get('block:'+selectedPage);
    const item=source?.boxes?.find(item=>item?.absorbedIntoBlockId==null&&
      String(item.blockId)===selectedBlockId&&Array.isArray(item.bbox));
    if(!item||!Array.isArray(source.pageSize))return null;
    const key=JSON.stringify([revision,selectedPage,selectedBlockId,source.pageSize,item.bbox]);
    return {key,page:selectedPage,bbox:item.bbox,pageSize:source.pageSize};
  };
  /** V2-adapter extension of V1's PDF.js text-layer API: read a specific
   * bbox without changing the PDF viewer's selected block or scroll state.
   * The original PDF.js document remains the ONE text authority.
   * Never substitute OCR/Markdown when the native text layer is missing.
   */
  async function readNativeTextInBox({page,bbox,pageSize}={}){
    if(disposed||!ready||!pdf||!Number.isInteger(page)||page<1||
       page>pdf.numPages||!Array.isArray(pageSize)||pageSize.length!==2||
       !Array.isArray(bbox)||bbox.length!==4||
       !bbox.every(Number.isFinite)||bbox[2]<=bbox[0]||bbox[3]<=bbox[1])return '';
    const doc=pdf,token=revision;
    let pending=nativePageTexts.get(page);
    if(!pending){
      pending=doc.getPage(page).then(async originalPage=>({
        viewport:originalPage.getViewport({scale:1}),
        content:await originalPage.getTextContent(),
      }));
      nativePageTexts.set(page,pending);
    }
    try{
      const {viewport,content}=await pending;
      if(disposed||doc!==pdf||token!==revision)return '';
      return pdfTextInBox(content,viewport,pageSize,bbox);
    }catch{
      // Unavailable text layer is not a permission to fall back to OCR.
      if(nativePageTexts.get(page)===pending)nativePageTexts.delete(page);
      return '';
    }
  }
  const updateExtractButton=()=>{
    const target=selectedBox();
    const text=target?nativeBoxTexts.get(target.key):null;
    extract.disabled=extracting||typeof text!=='string'||!text.trim();
    extract.title=!extract.disabled?'提取覆盖框里的原始 PDF 文本层到 CM6 光标位置':
      '此框内没有可提取的 PDF 文本层文字';
    if(!target||nativeBoxTexts.has(target.key)||nativeBoxPending.has(target.key))return;
    nativeBoxPending.add(target.key);
    const doc=pdf;
    let pending=nativePageTexts.get(target.page);
    if(!pending){
      pending=doc.getPage(target.page).then(async page=>({
        viewport:page.getViewport({scale:1}),content:await page.getTextContent(),
      }));
      nativePageTexts.set(target.page,pending);
    }
    void pending.then(({viewport,content})=>{
      if(disposed||doc!==pdf)return;
      nativeBoxTexts.set(target.key,pdfTextInBox(content,viewport,target.pageSize,target.bbox));
    }).catch(error=>{
      if(disposed||doc!==pdf)return;
      // A corrupt/unavailable native text layer must disable extraction,
      // never fall back to MinerU text or fabricate OCR content.
      nativeBoxTexts.set(target.key,'');
      onStatus('PDF · 原始文本层读取失败：'+error.message,'warning');
    }).finally(()=>{
      nativeBoxPending.delete(target.key);
      if(!disposed&&doc===pdf&&selectedBox()?.key===target.key)updateExtractButton();
    });
  };
  extract.addEventListener('click',async()=>{
    const target=selectedBox();
    if(extract.disabled||!target)return;
    const text=nativeBoxTexts.get(target.key);
    if(typeof text!=='string'||!text.trim())return;
    const id=selectedBlockId;
    extracting=true;updateExtractButton();
    try{await onExtractText?.({blockId:id,text});}
    catch(error){onStatus('PDF · 提取文本失败：'+error.message,'error');}
    finally{extracting=false;updateExtractButton();}
  });
  let revealFrame=0;
  // A location request owns its pending scroll until the actual bbox is
  // visible. Cached PDF overlays don't repaint on a repeat focus, and PDF.js
  // may reposition a page *after* changing the current page number.
  function scheduleFocusReveal(){
    if(disposed||!ready||!pdf||!focusRequest||blockDrag)return;
    if(revealFrame)cancelAnimationFrame(revealFrame);
    const request=focusRequest;
    revealFrame=requestAnimationFrame(()=>{
      revealFrame=0;
      if(disposed||focusRequest!==request||!ready||blockDrag)return;
      const host=viewer.getPageView(request.page-1)?.div;
      const box=formulaFocus?.page===request.page&&formulaFocus.id===request.id?
        host?.querySelector('.lab-ocr-pdf-formula-focus'):
        [...host?.querySelectorAll('.lab-ocr-pdf-overlay-box[data-block-ids]')??[]]
          .find(node=>node.dataset.blockIds.split(' ').includes(request.id));
      // An uncached or virtualized page will call us again when painted.
      if(!box?.isConnected)return;
      const correction=blockRevealScrollDelta(box.getBoundingClientRect(),
        scroller.getBoundingClientRect());
      if(correction.y)scroller.scrollTop+=correction.y;
      if(correction.x)scroller.scrollLeft+=correction.x;
      // PDF.js scroll/pagechange can run in the same frame. Verify AFTER its
      // render/scroll update before acknowledging this focus request.
      requestAnimationFrame(()=>{
        if(disposed||focusRequest!==request||blockDrag)return;
        const current=box.isConnected?box.getBoundingClientRect():null;
        if(!current)return;
        const remaining=blockRevealScrollDelta(current,scroller.getBoundingClientRect());
        if(Math.abs(remaining.x)<1&&Math.abs(remaining.y)<1){
          focusRequest=null;
        }else if((request.attempts??0)<4){
          request.attempts=(request.attempts??0)+1;
          scheduleFocusReveal();
        }
      });
    });
  }
  let lastNotifiedPage=null;
  const notifyPage=()=>{
    const page=viewer.currentPageNumber||1;
    if(page!==lastNotifiedPage){
      lastNotifiedPage=page;
      onPageChange?.(page);
    }
  };
  const overlayCache=new Map(),overlayPending=new Map(),overlayEpoch=new Map(),
    blockParents=new Map();
  const dropCandidatesByPage=new Map();
  let blockDrag=null,dragSuppressId=null,dragSuppressUntil=0;
  const railDepthByPage=new Map(),pbsLabelObservers=new Map();
  const pbsRelayoutByPage=new Map();
  // WebKit sometimes skips ResizeObserver notifications for max-content
  // buttons when a late stylesheet changes font metrics. A single CSS-change
  // observer also handles global font settings without polling or rereading SQL.
  let styleRefitPending=false;
  const refitAllPbsLabels=()=>{
    if(!disposed)for(const relayout of pbsRelayoutByPage.values())relayout();
  };
  const scheduleStyleRefit=()=>{
    if(disposed||!pbsRelayoutByPage.size)return;
    // WebKit may defer requestAnimationFrame while the PDF is off-screen.
    // Force a synchronous layout read right after CSS mutation so tags don't
    // temporarily occupy old rails, then correct again in the next frame.
    refitAllPbsLabels();
    if(styleRefitPending)return;
    styleRefitPending=true;
    requestAnimationFrame(()=>{
      styleRefitPending=false;
      refitAllPbsLabels();
    });
  };
  const cssObserver=new MutationObserver(scheduleStyleRefit);
  cssObserver.observe(document.head,{childList:true,subtree:true,attributes:true,
    attributeFilter:['style','class','media']});
  cssObserver.observe(document.documentElement,{attributes:true,attributeFilter:['style','class']});
  const labelGap=7; // actual button widths come from browser layout, not a fixed 78px chip
  function updateRailSpace(){
    let left=0,right=0;
    if(overlayLevel==='block')for(const depth of railDepthByPage.values()){
      left=Math.max(left,depth.left);right=Math.max(right,depth.right);
    }
    const requiredLeft=Math.max(88,3+left);
    const requiredRight=Math.max(88,3+right);
    const nextLeft=requiredLeft+'px',nextRight=requiredRight+'px';
    if(pages.style.paddingLeft!==nextLeft||pages.style.paddingRight!==nextRight){
      // Update scrollable paper gutters; never silently clip outer labels.
      const oldPaper=viewer.getPageView(Math.max(0,viewer.currentPageNumber-1))?.div;
      const oldX=oldPaper?.getBoundingClientRect().left;
      pages.style.paddingLeft=nextLeft;pages.style.paddingRight=nextRight;
      if(oldX!==undefined){
        const delta=oldPaper.getBoundingClientRect().left-oldX;
        if(Number.isFinite(delta))scroller.scrollLeft+=delta;
      }
    }
  }
  const resetRailSpace=()=>{railDepthByPage.clear();updateRailSpace();};
  const clearOverlayNodes=()=>{
    cancelBlockDrag(true);
    for(const observer of pbsLabelObservers.values())observer.disconnect();
    pbsLabelObservers.clear();pbsRelayoutByPage.clear();
    dropCandidatesByPage.clear();
    for(const node of pages.querySelectorAll('.lab-ocr-pdf-overlay-layer,.lab-ocr-pdf-pbs-layer,.lab-ocr-pdf-formula-focus,.lab-ocr-pdf-formula-all'))node.remove();
    resetRailSpace();
  };
  const blockIdOf=item=>item?.blockId==null?null:String(item.blockId);
  const announceDrag=(message,kind='info')=>{if(!disposed)onStatus('Block 手势 · '+message,kind);};
  function cancelBlockDrag(silent=false){
    const drag=blockDrag;
    if(!drag)return;
    blockDrag=null;
    clearTimeout(drag.timer);clearInterval(drag.scrollTimer);
    document.removeEventListener('pointermove',drag.onMove,true);
    document.removeEventListener('pointerup',drag.onUp,true);
    document.removeEventListener('pointercancel',drag.onCancel,true);
    scroller.removeEventListener('scroll',drag.onViewportShift);
    window.visualViewport?.removeEventListener('scroll',drag.onViewportShift);
    window.visualViewport?.removeEventListener('resize',drag.onViewportShift);
    drag.sourceButton.classList.remove('lab-ocr-pdf-drag-source');
    drag.target?.element?.classList.remove('lab-ocr-pdf-drop-target');
    drag.guide?.remove();drag.arrow?.remove();
    if(drag.active){dragSuppressId=drag.source.blockId;dragSuppressUntil=performance.now()+650;}
    try{if(drag.sourceButton.hasPointerCapture(drag.pointerId))
      drag.sourceButton.releasePointerCapture(drag.pointerId);}catch{}
    if(!silent)announceDrag('取消拖动，结构未修改');
  }
  function armBlockDrag(event,button,source){
    if(!onBlockDragIntent||overlayLevel!=='block'||blockDrag||event.button!==0)return;
    const drag={source,sourceButton:button,pointerId:event.pointerId,
      pointerType:event.pointerType,startX:event.clientX,startY:event.clientY,
      x:event.clientX,y:event.clientY,active:false,target:null,placement:null,
      arrow:null,guide:null,timer:null,scrollTimer:null};
    blockDrag=drag;
    const moved=()=>Math.hypot(drag.x-drag.startX,drag.y-drag.startY);
    const viewRect=()=>scroller.getBoundingClientRect();
    const guideAt=(target)=>{
      if(!drag.guide||drag.guide.dataset.blockId!==target.blockId){
        drag.guide?.remove();
        const guide=document.createElement('div');
        guide.className='lab-ocr-pdf-drop-guide';guide.dataset.blockId=target.blockId;
        for(const placement of target.slots){
          const item=document.createElement('span');
          item.dataset.placement=placement;
          item.textContent=({before:'之前',child:'作为子块',after:'之后'})[placement];
          guide.append(item);
        }
        document.body.append(guide);drag.guide=guide;
      }
      const box=target.button.getBoundingClientRect();
      const clip=viewRect();
      const guideRect=drag.guide.getBoundingClientRect();
      const width=guideRect.width,height=guideRect.height;
      const desiredLeft=Math.max(clip.left+3,Math.min(box.left+(box.width-width)/2,
        clip.right-width-3));
      const desiredTop=box.bottom+height+8<=clip.bottom?box.bottom+4:
        Math.max(clip.top+3,box.top-height-4);
      // iPad pinch-zoom shifts fixed overlays into the visual viewport.
      // Convert the label's client coordinates into this guide's own
      // fixed CSS frame; raw style.left=box.left is NOT equivalent.
      positionFixedOverlayAt(drag.guide,desiredLeft,desiredTop);
    };
    const update=(x,y)=>{
      if(blockDrag!==drag)return;
      drag.x=x;drag.y=y;
      if(!drag.active){
        if(moved()>11)cancelBlockDrag(true); // Normal scroll or incidental swipe.
        return;
      }
      const clip=viewRect();
      const candidates=[...dropCandidatesByPage.values()].flat()
        .filter(c=>c.button.isConnected&&c.element?.isConnected)
        .map(c=>({...c,badgeRect:c.button.getBoundingClientRect(),
          coverRect:c.element.getBoundingClientRect()}));
      const sticky=drag.target&&drag.guide&&(()=>{
        const r=drag.guide.getBoundingClientRect();
        return x>=r.left-5&&x<=r.right+5&&y>=r.top-5&&y<=r.bottom+5;
      })();
      const hit=moved()>=12?(sticky?drag.target:
        pickBlockDropTarget(candidates,{x,y,source,clip})):null;
      if(drag.target?.blockId!==hit?.blockId){
        drag.target?.element?.classList.remove('lab-ocr-pdf-drop-target');
        drag.guide?.remove();drag.guide=null;
      }
      drag.target=hit||null;
      drag.placement=null;
      if(hit){
        hit.element.classList.add('lab-ocr-pdf-drop-target');
        guideAt(hit);
        const rect=drag.guide.getBoundingClientRect();
        const onGuide=x>=rect.left-5&&x<=rect.right+5&&y>=rect.top-5&&y<=rect.bottom+5;
        if(onGuide)drag.placement=blockDropZone(x,rect,hit.slots);
        else if(hit.slots.length===1)drag.placement=hit.slots[0];
        else{
          const cover=hit.coverRect,ratio=(y-cover.top)/Math.max(1,cover.height);
          drag.placement=hit.slots[Math.max(0,Math.min(hit.slots.length-1,
            Math.floor(ratio*hit.slots.length)))];
        }
        drag.guide.dataset.placement=drag.placement;
        for(const node of drag.guide.children)
          node.classList.toggle('active',node.dataset.placement===drag.placement);
      }
      announceDrag(hit?`${source.pbs} → ${hit.pbs} · ${({before:'之前',child:'作为子块',after:'之后'})[drag.placement]} · 松手应用`:
        '箭头拖向目标覆盖框，选择落点（未命中不修改）');
      const start=button.getBoundingClientRect(),head=drag.guide?.getBoundingClientRect();
      const sx=(start.left+start.right)/2,sy=(start.top+start.bottom)/2;
      const slot=head&&hit?hit.slots.indexOf(drag.placement):-1;
      const ex=head&&slot>=0?head.left+(slot+.5)*head.width/hit.slots.length:x;
      const ey=head?(head.top+head.bottom)/2:y;
      // All of the above are *client* coordinates. SVG paths and circles
      // must use the SVG's own coordinates, whose fixed origin/scale can
      // differ from client 0,0 on zoomed iPad Safari.
      const origin=clientToOverlayPoint(drag.arrow,sx,sy);
      const end=clientToOverlayPoint(drag.arrow,ex,ey);
      const bend=(origin.x+end.x)/2;
      drag.arrow.querySelector('path').setAttribute('d',
        `M ${origin.x} ${origin.y} Q ${bend} ${Math.min(origin.y,end.y)-26} ${end.x} ${end.y}`);
      drag.arrow.querySelector('circle').setAttribute('cx',String(end.x));
      drag.arrow.querySelector('circle').setAttribute('cy',String(end.y));
    };
    const scroll=()=>{
      if(!drag.active||blockDrag!==drag||moved()<12)return;
      const rect=viewRect();
      if(drag.x<rect.left||drag.x>rect.right||
         drag.y<rect.top||drag.y>rect.bottom)return;
      const edge=46,rate=19;
      const towardBottom=Math.max(0,Math.min(1,(drag.y-(rect.bottom-edge))/edge));
      const towardTop=Math.max(0,Math.min(1,((rect.top+edge)-drag.y)/edge));
      const delta=towardBottom?rate*towardBottom:towardTop?-rate*towardTop:0;
      if(delta){const prior=scroller.scrollTop;scroller.scrollTop+=delta;
        if(prior!==scroller.scrollTop)update(drag.x,drag.y);}
    };
    drag.onMove=e=>{if(e.pointerId===drag.pointerId)update(e.clientX,e.clientY);};
    drag.onUp=e=>{
      if(e.pointerId!==drag.pointerId)return;
      const active=drag.active,target=drag.target,placement=drag.placement;
      cancelBlockDrag(true);
      if(!active)return;
      e.preventDefault();e.stopPropagation();
      if(!target||!placement){announceDrag('未命中有效落点，结构不变');return;}
      announceDrag(`申请 ${source.pbs} → ${target.pbs} · ${placement} …`);
      Promise.resolve().then(()=>onBlockDragIntent?.({
        sourceBlockId:Number(source.blockId),
        targetBlockId:Number(target.blockId),placement,page:source.page
      })).catch(error=>announceDrag('写入失败：'+error.message,'error'));
    };
    drag.onCancel=e=>{if(e.pointerId===drag.pointerId)cancelBlockDrag();};
    drag.onViewportShift=()=>{if(blockDrag===drag&&drag.active)update(drag.x,drag.y);};
    document.addEventListener('pointermove',drag.onMove,true);
    document.addEventListener('pointerup',drag.onUp,true);
    document.addEventListener('pointercancel',drag.onCancel,true);
    scroller.addEventListener('scroll',drag.onViewportShift,{passive:true});
    window.visualViewport?.addEventListener('scroll',drag.onViewportShift,{passive:true});
    window.visualViewport?.addEventListener('resize',drag.onViewportShift,{passive:true});
    try{button.setPointerCapture(event.pointerId);}catch{}
    drag.timer=setTimeout(()=>{
      if(blockDrag!==drag)return;
      drag.active=true;button.classList.add('lab-ocr-pdf-drag-source');
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.classList.add('lab-ocr-pdf-drag-arrow');
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      const circle=document.createElementNS('http://www.w3.org/2000/svg','circle');
      circle.setAttribute('r','5');svg.append(path,circle);document.body.append(svg);
      drag.arrow=svg;
      drag.scrollTimer=setInterval(scroll,32);
      announceDrag(`已抓住 ${source.pbs} · 指向覆盖框选择「之前／作为子块／之后」`);
      update(drag.x,drag.y);
    },370);
  }
  // Geometry dedup must NOT dedup distinct logical PBS labels. A parent and
  // its s1 (or two siblings) can have identical MinerU bboxes. Reuse one
  // coverage rectangle, but retain one clickable tag per distinct PBS.
  // Same-PBS aliases from overlapping processing groups share a single tag.
  function includePbsLabel(entry,item,bbox){
    if(overlayLevel!=='block')return;
    const blockId=blockIdOf(item),pbs=item?.pbs==null?'':String(item.pbs);
    if(!blockId||!pbs)return;
    const existing=entry.labels.find(label=>label.pbs===pbs);
    if(existing){
      existing.blockIds.add(blockId);
      existing.sourceEmpty&&=item?.sourceEmpty===true;
      return;
    }
    entry.labels.push({pbs,blockId,group:String(item.blockGroup??''),
      parentBlockId:item.parentBlockId,bbox,sourceEmpty:item?.sourceEmpty===true,
      blockIds:new Set([blockId])});
  }
  const highlightKind=ids=>blockHighlight(ids,selectedBlockId,blockParents);
  const reviewPairSide=ids=>{
    const values=ids.map(String);
    const sides=reviewPair.filter(item=>values.includes(item.id)).map(item=>item.side);
    return sides.length===2?'both':sides[0]??'';
  };
  function setReviewPair(pair=null){
    if(disposed)throw Error('PDF Viewer 已销毁');
    if(pair!==null&&(!Array.isArray(pair)||pair.length!==2||
       pair.some(item=>!item||!['before','after'].includes(item.side)||
         !Number.isSafeInteger(item.blockId)||item.blockId<1||
         !Number.isInteger(item.page)||item.page<1)))
      throw Error('PDF 双端审阅目标无效');
    reviewPair=pair?.map(item=>({id:String(item.blockId),page:item.page,side:item.side}))??[];
    updateSelectedNodes();
    return reviewPair.length;
  }
  function setEmptyMdBlocks(ids=[]){
    if(disposed)throw Error('PDF Viewer 已销毁');
    if(!Array.isArray(ids)||ids.some(id=>!Number.isSafeInteger(id)||id<1))
      throw Error('PDF 空文本块 BlockID 无效');
    mdEmptyBlockIds=new Set(ids.map(String));
    updateSelectedNodes();
    return mdEmptyBlockIds.size;
  }
  const updateSelectedNodes=()=>{
    for(const node of pages.querySelectorAll('.lab-ocr-pdf-overlay-box[data-block-ids],.lab-ocr-pdf-pbs-tag[data-block-ids]')){
      const state=highlightKind(node.dataset.blockIds.split(' '));
      node.dataset.selected=String(state==='direct');
      node.dataset.familySelected=String(state==='family');
      const hostPage=Number(node.closest('.page[data-page-number]')?.dataset.pageNumber);
      const ids=node.dataset.blockIds.split(' ');
      const empty=ids.some(id=>mdEmptyBlockIds.has(id));
      node.dataset.mdEmpty=String(empty);
      const side=reviewPairSide(ids.filter(id=>reviewPair.some(item=>
        item.id===id&&item.page===hostPage)));
      if(side)node.dataset.reviewPairSide=side;
      else delete node.dataset.reviewPairSide;
    }
  };
  function activateBlock(meta,notify){
    if(!meta?.blockId)return;
    selectedBlockId=String(meta.blockId);selectedPage=meta.page;
    formulaFocus=null;
    pages.querySelectorAll('.lab-ocr-pdf-formula-focus').forEach(node=>node.remove());
    focusRequest=null;
    if(revealFrame){cancelAnimationFrame(revealFrame);revealFrame=0;}
    updateSelectedNodes();updateExtractButton();
    if(notify)onBlockSelect?.({...meta,blockId:selectedBlockId});
  }
  /** All formula geometry is a read-only presentation supplied by the Lab
   * workflow. Only visible PDF.js page divs get DOM markers; no OCR queries,
   * image fetches or persistent cache of alternate source truth. */
  function paintAllFormulaHighlights(page){
    const host=viewer.getPageView(page-1)?.div;
    if(!host)return false;
    host.querySelectorAll('.lab-ocr-pdf-formula-all').forEach(node=>node.remove());
    for(const item of allFormulaHighlights){
      if(item.page!==page)continue;
      const [width,height]=item.pageSize;
      const [x1,y1,x2,y2]=item.bbox;
      if(x1<0||y1<0||x2>width||y2>height)continue;
      const mark=document.createElement('div');
      mark.className='lab-ocr-pdf-formula-all';
      mark.dataset.formulaId=item.id;
      mark.style.left=(x1/width*100)+'%';
      mark.style.top=(y1/height*100)+'%';
      mark.style.width=((x2-x1)/width*100)+'%';
      mark.style.height=((y2-y1)/height*100)+'%';
      host.append(mark);
    }
    return true;
  }
  function setFormulaHighlights(rows=[]){
    if(disposed)throw Error('PDF Viewer 已销毁');
    if(!Array.isArray(rows))throw TypeError('PDF LaTeX 标记必须为数组');
    allFormulaHighlights=rows.filter(item=>
      item&&typeof item.id==='string'&&Number.isInteger(item.page)&&item.page>0&&
      Array.isArray(item.pageSize)&&item.pageSize.length===2&&
      item.pageSize.every(n=>Number.isFinite(n)&&n>0)&&
      Array.isArray(item.bbox)&&item.bbox.length===4&&
      item.bbox.every(Number.isFinite)&&item.bbox[2]>item.bbox[0]&&
      item.bbox[3]>item.bbox[1]);
    for(const host of pages.querySelectorAll('.page[data-page-number]'))
      paintAllFormulaHighlights(Number(host.dataset.pageNumber));
    return allFormulaHighlights.length;
  }
  function paintFormulaFocus(page,size){
    const host=viewer.getPageView(page-1)?.div;
    if(!host)return false;
    host.querySelector('.lab-ocr-pdf-formula-focus')?.remove();
    if(!formulaFocus||formulaFocus.page!==page||
       !Array.isArray(size)||size.length!==2||
       !size.every(n=>Number.isFinite(n)&&n>0))return false;
    const [x1,y1,x2,y2]=formulaFocus.bbox;
    if(x1<0||y1<0||x2>size[0]||y2>size[1])return false;
    const box=document.createElement('div');
    box.className='lab-ocr-pdf-formula-focus';
    box.dataset.formulaBlockId=formulaFocus.id;
    box.dataset.formulaKind=formulaFocus.kind??'display';
    box.style.left=(x1/size[0]*100)+'%';
    box.style.top=(y1/size[1]*100)+'%';
    box.style.width=((x2-x1)/size[0]*100)+'%';
    box.style.height=((y2-y1)/size[1]*100)+'%';
    host.append(box);
    return true;
  }
  function paintPageBoxes(page,data){
    if(disposed||!pdf||overlayLevel==='off'||page>pdf.numPages)return;
    // PDF.js can issue pagechanging/pagerendered while the pointer is held
    // and the source page scrolls away. Replacing the source PBS button then
    // loses pointer capture and cancels a valid adjacent-page drag.
    // Its original geometry/BlockID remain unchanged throughout the gesture;
    // keep the source DOM stable until pointerup/pointercancel.
    if(blockDrag?.active&&blockDrag.source.page===page)return;
    // Keep geometry cached as supplied by SQL, but always paint identifiers
    // and family relations projected from the current CM6 runtime.
    if(overlayLevel==='block'&&projectPage)data=projectPage(data);
    if(blockDrag?.source.page===page)cancelBlockDrag(true);
    dropCandidatesByPage.delete(page);
    const pageView=viewer.getPageView(page-1);
    const host=pageView?.div;
    if(!host)return;
    host.querySelector('.lab-ocr-pdf-overlay-layer')?.remove();
    pbsLabelObservers.get(page)?.disconnect();pbsLabelObservers.delete(page);
    pbsRelayoutByPage.delete(page);
    host.querySelector('.lab-ocr-pdf-pbs-layer')?.remove();
    if(overlayLevel!=='block'){railDepthByPage.delete(page);updateRailSpace();}
    const size=data?.pageSize;
    if(!Array.isArray(size)||size.length!==2||!size.every(n=>Number.isFinite(n)&&n>0))return;
    if(data.page!==page||data.level!==overlayLevel||!Array.isArray(data.boxes))return;
    // Read-only identity map includes every source Block, even invisible
    // block groups and deduplicated aliases; PBS text is never a key.
    indexBlockParents(blockParents,data.boxes);
    // Refuse misleading labels when MinerU and PDF have incompatible axes.
    const viewport=pageView.viewport;
    if(viewport?.width&&viewport?.height){
      const ratio=size[0]/size[1],actual=viewport.width/viewport.height;
      if(Math.abs(ratio-actual)>actual*.04)return;
    }
    const layer=document.createElement('div');
    layer.className='lab-ocr-pdf-overlay-layer';
    layer.dataset.level=overlayLevel;layer.dataset.page=String(page);
    const clamp=(value,max)=>Math.max(0,Math.min(value,max));
    const seenIds=new Map(),seenRectangles=new Map(),visibleRects=[];
    // Display a single representative for near-identical geometries across
    // groups, but retain every alias Block ID for AG→PDF reverse navigation.
    const priority={para_blocks:0,discarded_blocks:1,preproc_blocks:2};
    const boxes=data.boxes.filter(item=>item?.absorbedIntoBlockId==null&&
      (blockGroups===null||blockGroups.has(String(item?.blockGroup??''))))
      .map((item,index)=>({item,index}));
    boxes.sort((a,b)=>(priority[a.item?.blockGroup]??3)-(priority[b.item?.blockGroup]??3)||a.index-b.index);
    for(const {item} of boxes){
      const rect=item?.bbox;
      if(!Array.isArray(rect)||rect.length!==4||!rect.every(Number.isFinite))continue;
      const [x1,y1,x2,y2]=rect;
      const left=clamp(x1,size[0]),top=clamp(y1,size[1]);
      const right=clamp(x2,size[0]),bottom=clamp(y2,size[1]);
      if(right<=left||bottom<=top)continue;
      const id=item.id==null?'':String(item.id);
      const rectKey=[left,top,right,bottom].map(n=>n.toFixed(4)).join(':');
      const group=String(item?.blockGroup??'');
      const area=(right-left)*(bottom-top);
      let duplicate=(id&&seenIds.get(id))||seenRectangles.get(rectKey);
      if(!duplicate)duplicate=visibleRects.find(prior=>{
        if(prior.group===group)return false;
        const ix=Math.max(0,Math.min(right,prior.right)-Math.max(left,prior.left));
        const iy=Math.max(0,Math.min(bottom,prior.bottom)-Math.max(top,prior.top));
        const intersection=ix*iy;
        return area+prior.area-intersection>0&&
          intersection/(area+prior.area-intersection)>=0.94;
      });
      const blockId=blockIdOf(item);
      if(duplicate){
        duplicate.sourceEmpty&&=item?.sourceEmpty===true;
        if(blockId)duplicate.blockIds.add(blockId);
        includePbsLabel(duplicate,item,[left,top,right,bottom]);
        if(id)seenIds.set(id,duplicate);
        seenRectangles.set(rectKey,duplicate);
        continue;
      }
      const entry={left,top,right,bottom,area,group,item,
        sourceEmpty:item?.sourceEmpty===true,
        blockIds:new Set(blockId?[blockId]:[]),labels:[],element:null};
      includePbsLabel(entry,item,[left,top,right,bottom]);
      visibleRects.push(entry);
      if(id)seenIds.set(id,entry);
      seenRectangles.set(rectKey,entry);
      const box=document.createElement('div');box.className='lab-ocr-pdf-overlay-box';
      box.dataset.id=id;
      box.dataset.child=String(item?.parentBlockId!==null&&item?.parentBlockId!==undefined);
      box.style.left=(left/size[0]*100)+'%';box.style.top=(top/size[1]*100)+'%';
      box.style.width=((right-left)/size[0]*100)+'%';
      box.style.height=((bottom-top)/size[1]*100)+'%';
      entry.element=box;layer.append(box);
    }
    for(const entry of visibleRects){
      entry.element.dataset.blockIds=[...entry.blockIds].join(' ');
      entry.element.dataset.sourceEmpty=String(entry.sourceEmpty);
      const highlight=highlightKind(entry.blockIds);
      entry.element.dataset.selected=String(highlight==='direct');
      entry.element.dataset.familySelected=String(highlight==='family');
    }
    host.append(layer);
    if(overlayLevel==='block'){
      // PBS tags live OUTSIDE the page paper in independent fixed-pixel rails.
      // SVG leaders use the same page pixel coordinate frame as PDF.js.
      const tagLayer=document.createElement('div');
      tagLayer.className='lab-ocr-pdf-pbs-layer';tagLayer.dataset.page=String(page);
      const width=viewport.width,height=viewport.height;
      const labelInputs=visibleRects.flatMap(entry=>entry.labels.map(label=>({
        pbs:label.pbs,blockId:label.blockId,group:label.group,
        parentBlockId:label.parentBlockId,blockIds:label.blockIds,
        sourceEmpty:label.sourceEmpty,
        bbox:[label.bbox[0]/size[0]*width,label.bbox[1]/size[1]*height,
          label.bbox[2]/size[0]*width,label.bbox[3]/size[1]*height],
      })));
      const placements=layoutPbsLabels(labelInputs,width,height);
      const ns='http://www.w3.org/2000/svg';
      const leaders=document.createElementNS(ns,'svg');
      leaders.setAttribute('viewBox',`0 0 ${width} ${height}`);
      leaders.setAttribute('preserveAspectRatio','none');
      leaders.classList.add('lab-ocr-pdf-pbs-leaders');
      const badges=[],dropCandidates=[];
      for(const placement of placements){
        const button=document.createElement('button');button.type='button';
        button.className='lab-ocr-pdf-pbs-tag';
        button.dataset.side=placement.side;
        button.dataset.lane=String(placement.lane);
        button.dataset.child=String(placement.parentBlockId!==null&&placement.parentBlockId!==undefined);
        button.dataset.sourceEmpty=String(placement.sourceEmpty===true);
        button.dataset.blockId=placement.blockId;
        button.dataset.blockIds=[...placement.blockIds].join(' ');
        const highlight=highlightKind(placement.blockIds);
        button.dataset.selected=String(highlight==='direct');
        button.dataset.familySelected=String(highlight==='family');
        button.style.top=placement.top+'px';
        button.textContent=placement.pbs;
        button.title=`${placement.pbs} · Block ID ${placement.blockId} · ${placement.group}`+
          (placement.sourceEmpty?' · OCR 已吸收（原始基础块无内容）':'');
        button.setAttribute('aria-label',`定位 ${placement.pbs}`);
        button.addEventListener('click',()=>{
          if(dragSuppressId===placement.blockId&&performance.now()<dragSuppressUntil)return;
          activateBlock({blockId:placement.blockId,
            pbs:placement.pbs,page,blockGroup:placement.group},true);
        });
        const source={blockId:placement.blockId,pbs:placement.pbs,page,
          parentBlockId:placement.parentBlockId==null?null:String(placement.parentBlockId)};
        const entry=visibleRects.find(record=>record.blockIds.has(placement.blockId));
        if(entry?.element){
          dropCandidates.push({...source,button,element:entry.element});
          button.addEventListener('pointerdown',event=>armBlockDrag(event,button,source));
        }
        badges.push({placement,button});
        tagLayer.append(button);
      }
      host.append(tagLayer);
      dropCandidatesByPage.set(page,dropCandidates);
      // Place by ACTUAL browser rectangles rather than assumed glyph widths.
      // The next tag moves outward only if its displayed vertical interval
      // would intersect a prior tag. This also handles late font loading,
      // different PBS lengths and dynamic iPad text metrics.
      const positionBadges=()=>{
        if(!tagLayer.isConnected)return;
        const placed={left:[],right:[]},depth={left:0,right:0};
        leaders.replaceChildren();
        for(const {placement,button} of badges){
          const side=placement.side;
          // Offsets and inline positions are in the same layout-pixel frame;
          // getBoundingClientRect() can have a different transform scale on
          // WebKit PDF.js page re-render and must not be mixed with offsetTop.
          const widthPx=button.offsetWidth,heightPx=button.offsetHeight;
          const top=button.offsetTop;
          let near=labelGap;
          const vertical=placed[side].filter(p=>top<p.top+p.height+3&&top+heightPx+3>p.top)
            .sort((x,y)=>x.near-y.near);
          for(const existing of vertical){
            if(near<existing.far+labelGap&&near+widthPx+labelGap>existing.near)
              near=existing.far+labelGap;
          }
          const far=near+widthPx;
          if(side==='left')button.style.left=-far+'px';
          else button.style.right=-far+'px';
          placed[side].push({near,far,top,height:heightPx});
          depth[side]=Math.max(depth[side],far);
          const startX=side==='left'?-near:width+near;
          const edgeX=side==='left'?-2:width+2;
          const fromY=top+heightPx/2;
          const leader=document.createElementNS(ns,'polyline');
          leader.dataset.child=String(placement.parentBlockId!==null&&placement.parentBlockId!==undefined);
          leader.setAttribute('points',`${startX},${fromY} ${edgeX},${fromY} ${edgeX},${placement.anchorY} ${placement.anchorX},${placement.anchorY}`);
          leaders.append(leader);
        }
        railDepthByPage.set(page,depth);
        updateRailSpace();
      };
      tagLayer.prepend(leaders);
      positionBadges();
      // Fonts and user display settings can resize text *after* initial
      // placement. Refit every badge on size changes instead of leaving two
      // PBS labels at stale, potentially intersecting x-positions.
      const labelObserver=new ResizeObserver(()=>positionBadges());
      for(const {button} of badges)labelObserver.observe(button);
      pbsLabelObservers.set(page,labelObserver);
      pbsRelayoutByPage.set(page,positionBadges);
    }
    updateSelectedNodes();updateExtractButton();
    paintAllFormulaHighlights(page);
    paintFormulaFocus(page,size);
    if(focusRequest?.page===page)scheduleFocusReveal();
  }
  function requestOverlayPage(page){
    if(disposed||!pdf||!ready||overlayLevel==='off'||!loadOverlayPage)return;
    if(!Number.isInteger(page)||page<1||page>pdf.numPages)return;
    const key=overlayLevel+':'+page;
    if(overlayCache.has(key)){
      // pagechanging is a navigation notification, NOT a reason to replace
      // an already-painted overlay. Aside from needlessly doing DOM work,
      // that replacement destroys a held PBS drag when crossing the page.
      const host=viewer.getPageView(page-1)?.div;
      const layer=host?.querySelector('.lab-ocr-pdf-overlay-layer');
      const labels=host?.querySelector('.lab-ocr-pdf-pbs-layer');
      if(!layer||layer.dataset.level!==overlayLevel||
         (overlayLevel==='block'&&!labels))
        paintPageBoxes(page,overlayCache.get(key));
      else if(focusRequest?.page===page)scheduleFocusReveal();
      return;
    }
    if(overlayPending.has(key))return;
    const ticket={};
    overlayPending.set(key,ticket);
    const epoch=overlayEpoch.get(key)||0;
    const stamp=overlayRevision,level=overlayLevel,loader=loadOverlayPage;
    Promise.resolve().then(()=>loader(page,level)).then(result=>{
      if(disposed||stamp!==overlayRevision||level!==overlayLevel||
         (overlayEpoch.get(key)||0)!==epoch)return;
      if(result?.level!==level||result?.page!==page||!Array.isArray(result.boxes))
        throw Error('覆盖框返回结构或页码不匹配');
      overlayCache.set(key,result);
      paintPageBoxes(page,result);
      updateExtractButton();
    }).catch(error=>{
      if(!disposed&&stamp===overlayRevision&&!reportConflict(error))emit('覆盖框读取失败：'+error.message,'error');
    }).finally(()=>{if(overlayPending.get(key)===ticket)overlayPending.delete(key);});
  }
  function showOverlayPages(){
    if(!ready||!pdf||overlayLevel==='off')return;
    const current=viewer.currentPageNumber;
    for(const page of [current,current-1,current+1])requestOverlayPage(page);
  }
  // Include ALL visible pages at low zoom, where the viewport can show more
  // than current +/- one. The observer does no SQL work, only asks the
  // injected, page-scoped loader when a page approaches the viewport.
  const pageObserver=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(entry.isIntersecting)requestOverlayPage(Number(entry.target.dataset.pageNumber));
    }
  },{root:scroller,rootMargin:'150px 0px'});
  function observePages(){
    pageObserver.disconnect();
    if(!pdf)return;
    for(let i=0;i<pdf.numPages;i++){
      const node=viewer.getPageView(i)?.div;
      if(node)pageObserver.observe(node);
    }
  }
  function chooseOverlayLevel(level){
    if(!['off','block','span'].includes(level))throw Error('覆盖框粒度无效');
    if(level==='span'&&!allowSpan)throw Error('当前只有 para Block VIEW，尚未启用 Span 视图');
    overlayLevel=level;overlayRevision++;updateExtractButton();
    overlayCache.clear();overlayPending.clear();clearOverlayNodes();
    showOverlayPages();
  }
  function setOverlays(config={}){
    if(disposed)throw Error('PDF Viewer 已销毁');
    if(Object.hasOwn(config,'onPageChange')){
      if(config.onPageChange!==null&&typeof config.onPageChange!=='function')
        throw Error('PDF 翻页回调必须为函数或 null');
      onPageChange=config.onPageChange;
      if(onPageChange&&ready)onPageChange(viewer.currentPageNumber||1);
    }
    if(Object.hasOwn(config,'allowSpan')){
      allowSpan=Boolean(config.allowSpan);
      if(!allowSpan&&overlayLevel==='span')chooseOverlayLevel('block');
    }
    if(Object.hasOwn(config,'onExtractText')){
      if(config.onExtractText!==null&&typeof config.onExtractText!=='function')
        throw Error('PDF 提取文本回调必须是函数或 null');
      onExtractText=config.onExtractText;
    }
    // The public method accepts a {blockGroups} patch without resetting
    // the caller-configured overlay level or cached page geometry.
    const nextLevel=Object.hasOwn(config,'level')?config.level:overlayLevel;
    if(Object.hasOwn(config,'onBlockSelect')){
      if(config.onBlockSelect!==null&&typeof config.onBlockSelect!=='function')
        throw Error('PDF Block 选择回调必须是函数或 null');
      onBlockSelect=config.onBlockSelect;
    }
    if(Object.hasOwn(config,'onBlockDragIntent')){
      if(config.onBlockDragIntent!==null&&typeof config.onBlockDragIntent!=='function')
        throw Error('PDF Block 拖动回调必须是函数或 null');
      onBlockDragIntent=config.onBlockDragIntent;
    }
    if(Object.hasOwn(config,'projectPage')){
      if(config.projectPage!==null&&typeof config.projectPage!=='function')
        throw Error('PDF Block 运行态投影回调必须是函数或 null');
      projectPage=config.projectPage;
    }
    const nextLoader=Object.hasOwn(config,'loadPage')?config.loadPage:loadOverlayPage;
    if(!['off','block','span'].includes(nextLevel))throw Error('覆盖框粒度无效');
    if(nextLevel!=='off'&&typeof nextLoader!=='function')
      throw Error('Block/Span 覆盖框必须提供按页读取回调');
    if(nextLoader!==null&&typeof nextLoader!=='function')throw Error('覆盖框回调无效');
    const nextGroups=Object.hasOwn(config,'blockGroups')?config.blockGroups:
      (blockGroups===null?null:[...blockGroups]);
    if(nextGroups!==null&&(!Array.isArray(nextGroups)||
      !nextGroups.every(type=>typeof type==='string')))
      throw Error('块组筛选必须是字符串数组或 null');
    const normalized=nextGroups===null?null:new Set(nextGroups);
    const oldGroups=blockGroups===null?null:[...blockGroups].sort();
    const newGroups=normalized===null?null:[...normalized].sort();
    const groupsChanged=JSON.stringify(oldGroups)!==JSON.stringify(newGroups);
    const loaderChanged=nextLoader!==loadOverlayPage;
    const levelChanged=nextLevel!==overlayLevel;
    loadOverlayPage=nextLoader;
    blockGroups=normalized;updateExtractButton();
    if(levelChanged){chooseOverlayLevel(nextLevel);return true;}
    if(loaderChanged){
      blockParents.clear();selectedBlockId=null;selectedPage=null;updateExtractButton();
      overlayRevision++;overlayCache.clear();overlayPending.clear();
      clearOverlayNodes();showOverlayPages();
    }else if(groupsChanged){
      // Paint from immutable cached geometry. No SQL query, PDF re-fetch,
      // overlay append, zoom reset or page change for an AG group checkbox click.
      for(const [key,data] of overlayCache){
        if(key.startsWith(overlayLevel+':'))paintPageBoxes(data.page,data);
      }
      // Existing pages were just repainted; only request pages not cached.
      if(ready&&pdf&&overlayLevel!=='off'){
        const current=viewer.currentPageNumber;
        for(const page of [current,current-1,current+1]){
          if(!overlayCache.has(overlayLevel+':'+page))requestOverlayPage(page);
        }
      }
    }
    return true;
  }
  function focusBlock({id,page,reveal=true}){
    if(disposed)throw Error('PDF Viewer 已销毁');
    if((typeof id!=='string'&&typeof id!=='number')||!String(id)||
        !Number.isInteger(page)||page<1||(pdf&&page>pdf.numPages))throw Error('Block 定位身份或页码无效');
    if(typeof reveal!=='boolean')throw Error('PDF Block 定位模式必须是布尔值');
    selectedBlockId=String(id);selectedPage=page;updateExtractButton();
    formulaFocus=null;
    pages.querySelectorAll('.lab-ocr-pdf-formula-focus').forEach(node=>node.remove());
    // Drag/Undo/Redo are structural edits, NOT a navigation request. Keep
    // current PDF.js page, scale and visual scroll exactly where the user
    // left them. Explicit AG -> PDF navigation continues to reveal/scroll.
    focusRequest=reveal?{id:selectedBlockId,page,attempts:0}:null;
    if(revealFrame){cancelAnimationFrame(revealFrame);revealFrame=0;}
    if(overlayLevel!=='block'&&loadOverlayPage)chooseOverlayLevel('block');
    updateSelectedNodes();
    if(!reveal)return true;
    if(!ready||!pdf||page>pdf.numPages)return false;
    viewer.currentPageNumber=page;
    requestOverlayPage(page);
    scheduleFocusReveal();
    return true;
  }
  async function renderFormulaCrop({page,bbox,pageSize}={}){
    // AG may open while PDF.js is still warming its first page. Join the
    // existing loader, do not wrongly mark a valid formula image missing.
    if(!ready&&loading){try{await loading;}catch{return null;}}
    if(disposed||!ready||!pdf||!Number.isInteger(page)||
       page<1||page>pdf.numPages)return null;
    const sourceSize=Array.isArray(pageSize)?pageSize:
      overlayCache.get('block:'+page)?.pageSize;
    if(!Array.isArray(sourceSize))return null;
    const key=JSON.stringify([revision,page,bbox,sourceSize]);
    if(formulaCrops.has(key))return formulaCrops.get(key);
    const currentPdf=pdf,currentRevision=revision;
    const pending=(async()=>{
      try{
        const {planFormulaCrop}=await import('./pdf-formula-crop.js');
        const pdfPage=await currentPdf.getPage(page);
        const base=pdfPage.getViewport({scale:1});
        const plan=planFormulaCrop(bbox,sourceSize,base);
        if(!plan||disposed||currentPdf!==pdf)return null;
        const canvas=document.createElement('canvas');
        canvas.width=plan.width;canvas.height=plan.height;
        const ctx=canvas.getContext('2d',{alpha:false});
        if(!ctx)return null;
        ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
        const render=pdfPage.render({canvasContext:ctx,
          viewport:pdfPage.getViewport({scale:plan.scale}),
          transform:[1,0,0,1,plan.translateX,plan.translateY]});
        await render.promise;
        if(disposed||currentPdf!==pdf||currentRevision!==revision)return null;
        return canvas.toDataURL('image/png');
      }catch(error){
        if(!disposed&&currentPdf===pdf)
          onStatus('PDF 公式局部图生成失败：'+String(error?.message??error).slice(0,110),'warning');
        return null;
      }
    })();
    if(formulaCrops.size>70)formulaCrops.clear();
    formulaCrops.set(key,pending);
    return pending;
  }
  function focusFormula({id,page,bbox,kind=null,reveal=true}={}){
    if(!Array.isArray(bbox)||bbox.length!==4||
       !bbox.every(Number.isFinite)||bbox[2]<=bbox[0]||bbox[3]<=bbox[1])
      throw Error('PDF 公式 bbox 无效');
    if(![null,'inline','display'].includes(kind))throw Error('PDF 公式类型无效');
    // Reuse block focus, page warm-up, overlay load and scroll ownership.
    const accepted=focusBlock({id,page,reveal});
    formulaFocus={id:String(id),page,bbox:[...bbox],kind};
    const cached=overlayCache.get('block:'+page);
    if(cached)paintFormulaFocus(page,cached.pageSize);
    if(reveal&&focusRequest)scheduleFocusReveal();
    return accepted;
  }
  function clearFocus(){
    selectedBlockId=null;selectedPage=null;focusRequest=null;
    formulaFocus=null;
    pages.querySelectorAll('.lab-ocr-pdf-formula-focus').forEach(node=>node.remove());
    if(revealFrame){cancelAnimationFrame(revealFrame);revealFrame=0;}
    updateSelectedNodes();updateExtractButton();return true;
  }
  function invalidateOverlayPage(page,changedRows=[]){
    if(!Number.isInteger(page)||page<1||(pdf&&page>pdf.numPages))throw Error('失效 PDF 页码无效');
    for(const row of changedRows){
      if(row?.block_id!=null)blockParents.set(String(row.block_id),
        row.parent_block_id==null?null:String(row.parent_block_id));
    }
    for(const level of ['block','span']){
      const key=level+':'+page;
      overlayCache.delete(key);
      overlayEpoch.set(key,(overlayEpoch.get(key)||0)+1);
      overlayPending.delete(key); // Stale in-flight response cannot overwrite new PBS.
    }
    if(ready&&pdf&&overlayLevel!=='off')requestOverlayPage(page);
    return true;
  }
  function repaintOverlayPage(page){
    if(!Number.isInteger(page)||page<1||(pdf&&page>pdf.numPages))throw Error('PDF Block 页码无效');
    const cached=overlayCache.get('block:'+page);
    if(ready&&pdf&&cached&&overlayLevel==='block'){
      paintPageBoxes(page,cached);return true;
    }
    if(ready&&pdf&&overlayLevel==='block')requestOverlayPage(page);
    return false;
  }
  const emit=(message,kind='info')=>{if(!disposed)onStatus('PDF · '+message,kind);};
  const readyControls=()=>{pageInput.disabled=!ready;zoomSelect.disabled=!ready;
    updateExtractButton();};
  const updatePage=()=>{
    pageInput.value=String(viewer.currentPageNumber||1);
    if(pdf)count.textContent='/ '+pdf.numPages;
    readyControls();
  };
  const isV2=pdfUrlPrefix==='/labs/lab-ocr-v2/api/mineru-base/pdf?';
  const measurable=()=>scroller.clientWidth>=80&&scroller.clientHeight>=50;
  bus.on('pagesinit',()=>{
    if(!isV2||measurable()){viewer.currentScaleValue='page-width';viewer.update();}
    updatePage();observePages();showOverlayPages();
    notifyPage();
  });
  bus.on('pagechanging',()=>{updatePage();showOverlayPages();notifyPage();watchPageVersion();
    if(focusRequest)scheduleFocusReveal();});
  bus.on('pagerendered',event=>{
    if(event.error&&reportConflict(event.error))return;
    if(!event.error&&event.pageNumber===viewer.currentPageNumber)cancelVersionProbe();
    // PDF.js may replace a page's content during zoom/re-render. Reattach
    // its cached overlay once, without a database query or a PDF reload.
    const cached=overlayCache.get(overlayLevel+':'+event.pageNumber);
    if(cached)paintPageBoxes(event.pageNumber,cached);
    else paintAllFormulaHighlights(event.pageNumber);
    if(focusRequest?.page===event.pageNumber)scheduleFocusReveal();
    if(event.pageNumber!==1||!resolvePaint)return;
    const complete=resolvePaint;resolvePaint=null;complete(!event.error);
  });
  zoomSelect.addEventListener('change',()=>{
    if(!ready)return;
    const value=zoomSelect.value;
    if(value==='page-width')relayout();
    else viewer.currentScaleValue=String(Number(value)/100);
  });
  // Moving between split and single-pane layouts changes available width.
  // Preserve the chosen zoom mode instead of reloading the PDF.
  let lastWidth=0,lastHeight=0,resizeFrame=0;
  const relayout=()=>{
    if(disposed||(!ready&&!(isV2&&pdf&&resolvePaint)))return;
    // V2's Frame Dockview can momentarily collapse the PDF pane to 0px.
    // Guard ONLY the PDF.js fit preset; do not alter V1 multi-lane labels.
    if(pdfUrlPrefix!=='/labs/lab-ocr/api/ocr/pdf?'&&
       (scroller.clientWidth<80||scroller.clientHeight<50))return;
    if(zoomSelect.value==='page-width'){
      // PDF.js page-width fits paper edge-to-edge; leave 85px for each tag
      // rail outside the paper rather than covering text or clipping tags.
      viewer.currentScaleValue='page-width';
      const full=viewer.currentScale;
      const ratio=Math.max(.15,(scroller.clientWidth-184)/Math.max(1,scroller.clientWidth));
      viewer.currentScaleValue=String(Number((full*ratio).toFixed(5)));
    }else viewer.update();
    if(isV2&&!ready)viewer.update();
  };
  const resizeObserver=new ResizeObserver(()=>{
    const width=scroller.clientWidth,height=scroller.clientHeight;
    const changed=width!==lastWidth||isV2&&height!==lastHeight;
    if(isV2){lastWidth=width;lastHeight=height;}
    if(width&&changed){
      lastWidth=width;
      // PDF.js scale changes layout. Never perform them synchronously inside
      // ResizeObserver delivery, which can loop on iPad when Dockview moves
      // the same PDF surface between the split and single-pane containers.
      if(!resizeFrame)resizeFrame=requestAnimationFrame(()=>{
        resizeFrame=0;relayout();
      });
    }
  });
  resizeObserver.observe(scroller);
  pageInput.addEventListener('change',()=>{
    if(!ready)return;
    const next=Number(pageInput.value);
    if(Number.isInteger(next)&&next>=1&&next<=pdf.numPages)
      viewer.currentPageNumber=next;
    updatePage();
  });
  const destroyDocument=async()=>{
    cancelVersionProbe();pinnedUrl=null;
    if(resolvePaint){const done=resolvePaint;resolvePaint=null;done(false);}
    const oldTask=task;task=null;
    if(oldTask)await oldTask.destroy();
    pdf=null;ready=false;overlayRevision++;overlayCache.clear();overlayPending.clear();
    lastNotifiedPage=null;
    focusRequest=null;formulaFocus=null;reviewPair=[];mdEmptyBlockIds.clear();selectedBlockId=null;selectedPage=null;blockParents.clear();
    nativePageTexts.clear();nativeBoxTexts.clear();nativeBoxPending.clear();
    formulaCrops.clear();
    updateExtractButton();
    if(revealFrame){cancelAnimationFrame(revealFrame);revealFrame=0;}
    pageObserver.disconnect();
    clearOverlayNodes();viewer.setDocument(null);
    pageInput.value='1';count.textContent='/ —';zoomSelect.value='page-width';readyControls();
  };
  async function showLoadFailure(error,token){
    if(disposed||token!==revision)return;
    ready=false;onLoadFailure(error);
    try{await destroyDocument();}catch{}
    if(disposed||token!==revision)return;
    placeholder.textContent='PDF 加载失败：'+error.message;
    if(onRetry){
      const retry=document.createElement('button');retry.type='button';retry.textContent='重新加载 PDF';
      retry.addEventListener('click',()=>{retry.disabled=true;onRetry();},{once:true});
      placeholder.append(document.createElement('br'),retry);
    }
    placeholder.hidden=false;
    emit('加载失败：'+error.message,'error');
  }
  async function loadPdf(url){
    if(disposed)throw Error('PDF Viewer 已销毁');
    if(url!==null&&(typeof url!=='string'||!url.startsWith(pdfUrlPrefix)))
      throw Error('PDF 必须使用 Lab OCR 已授权读取地址');
    if(url===source&&loading)return loading;
    const token=++revision;
    source=url;ready=false;conflictSent=false;readyControls();
    loading=(async()=>{
      await destroyDocument();
      if(disposed||token!==revision)return false;
      if(!url){placeholder.hidden=false;return false;}
      placeholder.textContent='正在加载 PDF 首页…';placeholder.hidden=false;
      emit('开始加载书籍 PDF');
      try{
        // PDF.js owns HTTP streaming/range requests, cancellation and byte cache.
        // V2 uses only public options; do not prefetch unused bytes.
        let documentUrl=url,chunkSize=isV2?1048576:262144;
        if(isV2){
          placeholder.textContent='正在准备 PDF 优化副本…';
          const prepared=new URL(url,location.href);prepared.searchParams.set('prepare','1');
          const response=await fetch(prepared,{method:'HEAD',cache:'no-store',signal:AbortSignal.timeout(60000)});
          if(!response.ok)throw Error('PDF 准备失败 · HTTP '+response.status);
          if(disposed||token!==revision)return false;
          const variant=response.headers.get('X-OCR2MD-PDF-Variant');
          if(variant){
            const version=response.headers.get('X-OCR2MD-PDF-Version');
            const cache=response.headers.get('X-OCR2MD-PDF-Cache-Key');
            if(!/^[a-f0-9]{64}$/.test(version??'')||
              !['original','optimized'].includes(variant)||
              (variant==='optimized'&&!/^[a-f0-9]{64}$/.test(cache??'')))throw Error('PDF 准备版本无效');
            const pinned=new URL(url,location.href);pinned.searchParams.set('version',version);
            if(variant==='optimized'){pinned.searchParams.set('cache',cache);chunkSize=524288;}
            documentUrl=pinned.href;onPrepared(version);
          }
          placeholder.textContent='正在加载 PDF 首页…';
        }
        pinnedUrl=documentUrl;
        const active=getDocument({url:documentUrl,disableStream:true,disableAutoFetch:true,
          rangeChunkSize:chunkSize,stopAtErrors:true});
        task=active;
        active.onProgress=({loaded,total})=>{
          if(disposed||token!==revision||ready)return;
          placeholder.textContent='正在加载 PDF 首页… 已读取 '+(loaded/1048576).toFixed(1)+' / '+(total/1048576).toFixed(1)+' MiB';
        };
        const document=await active.promise;
        if(disposed||token!==revision)return false;
        pdf=document;
        const firstPaint=new Promise(resolve=>{resolvePaint=resolve;});
        viewer.setDocument(document);
        const painted=await firstPaint;
        if(disposed||token!==revision)return false;
        if(conflictSent)return false;
        if(!painted)throw Error('PDF 首页绘制失败');
        ready=true;placeholder.hidden=true;
        updatePage();relayout();showOverlayPages();notifyPage();
        emit(`已就绪 · ${document.numPages} 页，首页已绘制`,'ok');
        return true;
      }catch(error){
        if(disposed||token!==revision)return false;
        if(reportConflict(error))return false;
        await showLoadFailure(error,token);
        throw error;
      }
    })();
    return loading;
  }
  const getPageCount=()=>pdf?.numPages??0;
  async function getPageGeometry(page){
    if(!pdf||!Number.isSafeInteger(page)||page<1||page>pdf.numPages)return null;
    const document=pdf,p=await document.getPage(page);
    if(disposed||document!==pdf)return null;
    const v=p.getViewport({scale:1});
    return [v.width,v.height];
  }
  readyControls();
  return Object.freeze({loadPdf,getPageCount,getPageGeometry,
    getViewportState:()=>({page:viewer.currentPageNumber||1,zoom:zoomSelect.value}),
    restoreViewport({page,zoom}){
      if(!ready||!pdf)return false;
      if([...zoomSelect.options].some(o=>o.value===zoom)){
        zoomSelect.value=zoom;zoomSelect.dispatchEvent(new Event('change'));
      }
      viewer.currentPageNumber=Math.max(1,Math.min(pdf.numPages,page||1));
      updatePage();return true;
    },setOverlays,setFormulaHighlights,setReviewPair,setEmptyMdBlocks,
    focusBlock,focusFormula,renderFormulaCrop,readNativeTextInBox,clearFocus,invalidateOverlayPage,
    repaintOverlayPage,relayout,dispose(){
    if(disposed)return;
    disposed=true;cancelVersionProbe();revision++;overlayRevision++;overlayCache.clear();resizeObserver.disconnect();
    if(revealFrame)cancelAnimationFrame(revealFrame);revealFrame=0;focusRequest=null;
    nativePageTexts.clear();nativeBoxTexts.clear();nativeBoxPending.clear();
    formulaCrops.clear();
    if(resizeFrame)cancelAnimationFrame(resizeFrame);
    cssObserver.disconnect();clearOverlayNodes();
    pageObserver.disconnect();
    const oldTask=task;task=null;
    if(resolvePaint){const finish=resolvePaint;resolvePaint=null;finish(false);}
    void oldTask?.destroy().catch(()=>{});
    viewer.setDocument(null);root.remove();controls.remove();
  }});
}
