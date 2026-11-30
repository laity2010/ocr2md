import {renderMarkdown} from '../markdown-preview.js';
import {previewLocations} from './preview-locations.js';

export function mountMarkdownPane(host,onLocate){
 host.className='ocr-preview-pane transm-md-pane';host.dataset.previewMode='md';
 const bar=document.createElement('div');bar.className='ocr-preview-switchbar';
 const title=document.createElement('span');title.className='sentence-engine-label';title.textContent='MD 预览';bar.append(title);
 const scroll=document.createElement('div');scroll.className='ocr-preview-md-scroll';
 const body=document.createElement('div');body.className='ocr-markdown';body.id='transm-md-preview';body.setAttribute('aria-label','最终原句 Markdown 预览');
 scroll.append(body);host.append(bar,scroll);
 let source=null,projection=null,locations=previewLocations(null),highlight=null,anchors=[];
 const anchorRange=el=>({start:Number(el.dataset.sourceStart),end:Number(el.dataset.sourceEnd)});
 function click(event){
  // Preserve links, footnote controls and native callout summary gestures.
  if(!(event.target instanceof Element)||event.target.closest('a,button,input,summary'))return;
  const el=event.target.closest('[data-source-start][data-source-end]');
  if(!el||!body.contains(el))return;
  const {start,end}=anchorRange(el),line=locations.locate(start,end);
  if(line)onLocate(line.id);
 }
 body.addEventListener('click',click);
 return {
  setProjection(next){
   projection=next;locations=previewLocations(next);
   const value=next?.text??'';
   if(value===source)return;
   source=value;highlight=null;
   body.innerHTML=renderMarkdown(value);
   anchors=[...body.querySelectorAll('[data-source-start][data-source-end]')];
   if(!value)scroll.scrollTop=0;
  },
  select(line,move=true){
   highlight?.classList.remove('transm-preview-active');highlight=null;
   const range=locations.range(line);if(!range)return;
   let span=Infinity;
   for(const el of anchors){
    const {start,end}=anchorRange(el);
    if(!locations.locate(start,end)||start>=range.end||end<=range.start||!el.getClientRects().length)continue;
    if(end-start<span){highlight=el;span=end-start;}
   }
   if(!highlight)return;
   highlight.classList.add('transm-preview-active');
   if(move){
    const bounds=scroll.getBoundingClientRect(),rect=highlight.getBoundingClientRect();
    if(rect.top<bounds.top||rect.bottom>bounds.bottom)
     scroll.scrollTop+=rect.top-bounds.top-12;
   }
  },
  dispose(){body.removeEventListener('click',click);anchors=[];highlight=null;projection=null;source=null;}
 };
}
