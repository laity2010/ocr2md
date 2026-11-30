/** Minimal first-class Frame API: Dockview shell, no CMD/SQL/Media reads or writes. */
import {createDockview,themeAbyss} from 'dockview';
import {mountReadOnly,mountComparisons,reviewCheck} from '../transm/panes.js';
import {createAdoptionSession} from '../translation/adoption-session.js';
import {mountMarkdownPane} from '../transm/markdown-pane.js';
import 'dockview/dist/styles/dockview.css';
import '../workspace.css';
import '../outline-grid.css';
import '../ag-enum-filter-shared.css';
import '../settings-module.css';
import '../transm/layout.css';
function blankPane(name,onModuleChange,resources,onLocate,onSelection,onAll,onAdopt){
  const element=document.createElement('div');
  let owned=null;
  if(name==='source'){
    element.className='ocr-source-pane ocr-source-file-source sentence-pane';
    const bar=document.createElement('div');bar.className='ocr-source-file-toolbar';
    const select=document.createElement('select');select.className='ocr-source-file-select';
    select.setAttribute('aria-label','源码文件导航');
    const placeholder=new Option('选择源码文件…','');placeholder.disabled=true;
    select.add(placeholder);
    const group=document.createElement('optgroup');group.label='全局设置';
    group.append(new Option('settings.json','settings'));
    select.append(group);
    select.value='';
    select.addEventListener('change',()=>{if(['settings','transm'].includes(select.value))onModuleChange?.(select.value);});
    const actions=document.createElement('div');actions.className='ocr-source-undo-redo';
    actions.setAttribute('role','group');actions.setAttribute('aria-label','源码撤销与重做');
    const undo=document.createElement('button');undo.type='button';undo.id='undo';
    undo.textContent='↶';undo.setAttribute('aria-label','撤销');undo.title='没有绑定文档';undo.disabled=true;
    const redo=document.createElement('button');redo.type='button';redo.id='redo';
    redo.textContent='↷';redo.setAttribute('aria-label','重做');redo.title='没有绑定文档';redo.disabled=true;
    actions.append(undo,redo);
    const all=reviewCheck('全部','全部','显示全部最终原句；默认只显示校正分歧');
    resources.all=all.querySelector('input');resources.all.addEventListener('change',()=>onAll(resources.all.checked));
    bar.append(select,actions,all);element.append(bar);
    const body=document.createElement('div');body.className='ocr-cm-source frame-editor v2-source-session';
    body.id='editor';
    element.append(body);owned=()=>{const resource=mountReadOnly(body,onSelection);resources.source=resource;return resource;};
  }else if(name==='preview'){
    owned=()=>{const resource=mountMarkdownPane(element,onLocate);resources.preview=resource;return resource;};
  }else if(name==='comparison'){
    element.className='transm-comparison-stack';
    owned=()=>{const resource=mountComparisons(element,onAdopt);resources.comparison=resource;return resource;};
  }else throw Error('Unknown Frame pane '+name);
  return {element,init(){if(owned)this.resource=owned();},layout(){this.resource?.layout();},
    dispose(){this.resource?.dispose();}};
}

function addPanel(dockview,id,component,title,position){
  const panel=dockview.addPanel({id,component,title,...(position?{position}:{})});
  panel.group.header.hidden=true;panel.group.relayout();return panel;
}
// AI comparison left; final source and Markdown preview stacked right.
export function createFrameWorkspace(container,{onModuleChange=()=>{}}={}){
  const resources={};
  let comparison=null,session=null,visible=null,active=null,all=false,sized=false,lastWidth=0,lastHeight=0,disposed=false;
  function showLine(line,scroll=false,previewScroll=true){
    active=line?.id??null;resources.source?.select(line,scroll);
    resources.comparison?.show(comparison,line,session);
    resources.preview?.select(line,previewScroll);
  }
  const onLocate=id=>{const line=visible?.byLine.get(id);if(line)showLine(line,true);};
  const onSelection=pos=>showLine(visible?.at(pos));
  function render(previous,local=false){
    const old=visible;visible=session?.project(all)??null;
    const before=local?old?.byLine.get(previous):null,after=local?visible?.byLine.get(previous):null;
    if(before&&after)resources.source?.replaceText(before.from,before.to,visible.text.slice(after.from,after.to));
    else resources.source?.setText(visible?.text??'',{numbers:visible?.numbers??[]});
    resources.preview?.setProjection(visible);
    resources.all.checked=all;resources.all.disabled=!comparison;
    const line=visible?.byLine.get(previous)??visible?.lines.find(l=>l.id>=previous)??visible?.lines.at(-1);
    showLine(previous==null?visible?.lines[0]:line,!local,!local);
  }
  function onAll(checked){if(!comparison)return;const previous=active;all=checked;render(previous);}
  function onAdopt(ai,checked){if(active!==null&&session?.adopt(active,ai,checked))render(active,true);}
  const dockview=createDockview(container,{theme:themeAbyss,disableAutoResizing:true,
    createComponent:({name})=>blankPane(name,onModuleChange,resources,onLocate,onSelection,onAll,onAdopt)});
  const source=addPanel(dockview,'source','source','最终原句');
  addPanel(dockview,'comparison','comparison','AI 比较',{referencePanel:source,direction:'left'});
  const preview=addPanel(dockview,'preview','preview','MD 预览',{referencePanel:source,direction:'below'});
  // Single size owner: never feed hidden/zero measurements to Dockview.
  // Safari may deliver the previous hidden ResizeObserver entry after the
  // document is shown. Read the live container instead of the entry.
  function activate(){
    if(disposed)return;
    const w=container.clientWidth,h=container.clientHeight;
    if(container.hidden||!w||!h){lastWidth=lastHeight=0;return;}
    if(w!==lastWidth||h!==lastHeight){
      dockview.layout(w,h,true);
      lastWidth=w;lastHeight=h;
      if(!sized){
        source.api.setSize({width:Math.round(w*.4)});
        preview.api.setSize({height:Math.round(h*.5)});
        sized=true;
      }
    }
    resources.comparison?.layout();resources.source?.layout();resources.preview?.layout();
  }
  const observer=new ResizeObserver(()=>activate());
  observer.observe(container);
  return Object.freeze({setTransmRows(_rows,next=null){
    const previous=active;if(next!==comparison)session=next?createAdoptionSession(next):null;comparison=next;if(!next)all=false;
    resources.comparison?.sync(next?.aiIDs??[]);
    render(previous);
    activate();
  },activate,dispose(){disposed=true;observer.disconnect();dockview.dispose();}});
}
