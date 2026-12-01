import {renderMarkdown} from '../markdown-preview.js';
import {previewLocations} from './preview-locations.js';
import {mediaFileUrl} from './media-url.js';

// Dockview resource contract: layout and dispose are always present, even
// before the workspace is bound or while Settings hides the document panes.
export function mountMarkdownPane(host,onLocate){
 host.className='ocr-preview-pane transm-md-pane';host.dataset.previewMode='md';
 const bar=document.createElement('div');bar.className='ocr-preview-switchbar';
 const label=document.createElement('span');label.className='sentence-engine-label';label.textContent='MD 预览';
 bar.append(label);
 const scroll=document.createElement('div');scroll.className='ocr-preview-md-scroll';
 const body=document.createElement('div');body.className='ocr-markdown';body.id='transm-md-preview';body.setAttribute('aria-label','最终原句 Markdown 预览');
 scroll.append(body);host.append(bar,scroll);
 let source=null,mediaWorkspace='',locations=previewLocations(null),active=null,highlight=null,anchors=[],disposed=false;
 const bounds=el=>[Number(el.dataset.sourceStart),Number(el.dataset.sourceEnd)];
 function click(event){
  if(disposed||!(event.target instanceof Element)||event.target.closest('a,button,input,summary'))return;
  const el=event.target.closest('[data-source-start][data-source-end]');
  if(!el||!body.contains(el))return;
  const line=locations.locate(...bounds(el));if(line)onLocate(line.id);
 }
 function select(line,move=true){
  active=line;highlight?.classList.remove('transm-preview-active');highlight=null;
  const range=locations.range(line);if(disposed||!range)return;
  let span=Infinity;
  for(const el of anchors){
   const [start,end]=bounds(el),closed=el.closest('details:not([open])');
   if(closed&&closed!==el)continue;
   if(start>=range.end||end<=range.start||!locations.locate(start,end))continue;
   if(end-start<span){highlight=el;span=end-start;}
  }
  if(!highlight)return;
  highlight.classList.add('transm-preview-active');
  if(move&&scroll.clientHeight){
   const viewport=scroll.getBoundingClientRect(),rect=highlight.getBoundingClientRect();
   if(rect.top<viewport.top||rect.bottom>viewport.bottom)
    scroll.scrollTop+=rect.top-viewport.top-12;
  }
 }
 body.addEventListener('click',click);
 return Object.freeze({
  setProjection(next,workspace=''){
   if(disposed)return;
   locations=previewLocations(next);
   const value=next?.text??'';
   if(value===source&&workspace===mediaWorkspace)return;
   source=value;mediaWorkspace=workspace;active=null;highlight=null;
   // Resolve only inside a detached, inert template after sanitization,
   // before the browser can request a relative URL from the Lab's root.
   const fragment=document.createElement('template');
   fragment.innerHTML=renderMarkdown(value);
   for(const image of fragment.content.querySelectorAll('img[src]')){
    const url=mediaFileUrl(workspace,image.getAttribute('src'));
    if(url)image.setAttribute('src',url);
   }
   body.replaceChildren(fragment.content);
   anchors=[...body.querySelectorAll('[data-source-start][data-source-end]')];
   if(!value)scroll.scrollTop=0;
  },
  select,
  // Dockview may invoke layout synchronously during addPanel. CSS handles
  // sizing; retain current selection without pulling the scroll on resize.
  layout(){if(!disposed&&active)select(active,false);},
  dispose(){disposed=true;body.removeEventListener('click',click);anchors=[];active=null;highlight=null;}
 });
}
