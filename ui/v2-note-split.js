/** WP10A: read-only candidate plans. Physical MD Line remains authoritative.
 * A whole explicitly headed notes subsection must have a unique ordered
 * 1..N marker path. Do not guess between duplicate plausible boundaries.
 */
const normalize=s=>s.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
const noteHeading=/^(?:注释|注文|脚注|尾注|notes|endnotes|footnotes)$/iu;
const heading=row=>row.line_type==='title'?row.md_line.match(/^[ \t]{0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/u):null;
const excluded=new Set(['table','image','interline_equation','display_equation','formula']);
function markers(row){
  const text=row.md_line;
  if(excluded.has(row.block_type)||row.level||/^[ \t]*(?:\x60{3,}|~{3,}|\$\$|<table)/u.test(text))return [];
  const protectedRanges=[];
  for(const rx of [/\x60+[^\x60]*\x60+/gu,/\$[^$]*\$/gu,/<!--[\s\S]*?-->/gu,/\[[^\]]+\]\([^)]+\)/gu])
    for(const m of text.matchAll(rx))protectedRanges.push([m.index,m.index+m[0].length]);
  const out=[];
  for(const m of text.matchAll(/([1-9]\d{0,2})\\?\.(?:[ \t]+(?=\S)|(?=[\p{L}“‘"'(]))/gu)){
    const at=m.index;
    if(at&&!/[. \t]/u.test(text[at-1]))continue;
    if(protectedRanges.some(([a,b])=>at>=a&&at<b))continue;
    const head=/^[ \t]*$/u.test(text.slice(0,at));
    const start=head?at:text.slice(0,at).search(/[ \t]*$/u);
    out.push({number:Number(m[1]),row,at,start,head,end:at+m[0].length,
      missingSpace:!/[ \t]$/u.test(m[0])});
  }
  return out;
}
function pathFor(group,minEnd){
  const items=[];
  let fence=false,display=false,table=false,comment=false;
  for(const row of group.rows){
    const t=row.md_line;
    const f=/^[ \t]*(?:\x60{3,}|~{3,})/u.test(t);
    if(f){fence=!fence;continue;}
    if(/^\s*\$\$/u.test(t)&&((t.match(/\$\$/gu)||[]).length%2)){display=!display;continue;}
    if(/<table(?:\s|>)/iu.test(t))table=true;
    if(t.includes('<!--')&&!t.includes('-->'))comment=true;
    if(!fence&&!display&&!table&&!comment)items.push(...markers(row));
    if(/<\/table\s*>/iu.test(t))table=false;
    if(t.includes('-->'))comment=false;
  }
  const first=items.findIndex(m=>m.number===1&&m.head);
  if(first<0)return minEnd>=2?{last:0,reason:'未找到行首注 1；正文注引至少到 '+minEnd+'，须人工检查'}:null;
  const buckets=new Map();
  for(let pos=first;pos<items.length;pos++){
    const m=items[pos];const list=buckets.get(m.number)||[];
    list.push({...m,pos});buckets.set(m.number,list);
  }
  let nodes=(buckets.get(1)||[]).filter(m=>m.head).map(m=>({m,count:1,prev:null})),last=1;
  for(let n=2;n<=999;n++){
    const next=[];
    for(const m of buckets.get(n)||[]){
      let count=0,prev=null;
      for(const node of nodes)if(node.m.pos<m.pos){if(!prev)prev=node;count=Math.min(2,count+node.count);}
      if(count)next.push({m,count,prev});
    }
    if(!next.length)break;
    nodes=next;last=n;
  }
  const count=nodes.reduce((sum,n)=>Math.min(2,sum+n.count),0);
  if(last<2&&minEnd<2)return null;
  if(last<minEnd)return {last,reason:'连续编号只到 '+last+'，正文注引至少到 '+minEnd+'；须人工检查缺号'};
  if(count!==1)return {last,reason:'1–'+last+' 有多个可行拆分序列；重复编号候选：'+[...buckets].filter(([n,ms])=>n<=last&&ms.length>1).map(([n,ms])=>n+'（'+ms.map(m=>'行'+m.row.source_line+' / 字符'+(m.at+1)).join('、')+'）').join('；')+'；须人工仲裁'};
  const chosen=[];
  for(let node=nodes[0];node;node=node.prev)chosen.push(node.m);
  return {last,chosen:chosen.reverse()};
}
export function planContinuousNotes(index,references=[]){
  if(!index?.rows||!index.makeRef)throw Error('连续注文需要当前 MD Line 索引');
  const refsByLine=new Map();
  for(const ref of references)if(ref.evidence?.rule_id==='ref.latex-sup'){
    const n=Number(ref.number);if(Number.isSafeInteger(n)&&n>0)
      refsByLine.set(ref.line_no,Math.max(n,refsByLine.get(ref.line_no)||0));
  }
  // Main chapters and detached appendix headings may repeat. Heading
  // equivalence here is only a lower-bound safety hint, never a note pairing.
  const chapterRefs=new Map(),chapters=[],groups=[];
  let sectionLevel=0,group=null,inNotes=false,seenNotes=false,stack=[];
  for(const row of index.rows){
    const h=heading(row);
    if(h){
      const level=h[1].length,label=h[2];
      if(inNotes&&level<=sectionLevel){inNotes=false;group=null;}
      if(noteHeading.test(label.trim())){
        inNotes=true;seenNotes=true;sectionLevel=level;
        group={title:label,line:row.source_line,rows:[]};groups.push(group);continue;
      }
      if(inNotes){group={title:label,line:row.source_line,rows:[]};groups.push(group);continue;}
      if(!seenNotes){
        stack=stack.filter(c=>c.level<level);
        const chapter={level,label,key:normalize(label),max:0};stack.push(chapter);chapters.push(chapter);
      }
    }else if(inNotes&&group)group.rows.push(row);
    else if(!seenNotes&&refsByLine.has(row.source_line)){
      for(const c of stack)c.max=Math.max(c.max,refsByLine.get(row.source_line));
    }
  }
  for(const c of chapters){const matches=chapterRefs.get(c.key)||[];matches.push(c);chapterRefs.set(c.key,matches);}
  const results=[];
  for(const g of groups){
    const matches=chapterRefs.get(normalize(g.title))||[];
    const minEnd=matches.length===1?matches[0].max:0;
    const path=pathFor(g,minEnd);
    if(!path)continue;
    const updates=[];
    if(path.chosen){
      const byLine=new Map();
      for(const m of path.chosen){
        const a=byLine.get(m.row.source_line)||[];a.push(m);byLine.set(m.row.source_line,a);
      }
      for(const [line,ms] of byLine){
        const row=ms[0].row,original=row.md_line;
        let text=original;
        for(const m of [...ms].reverse()){
          if(m.missingSpace)text=text.slice(0,m.end)+' '+text.slice(m.end);
          if(!m.head)text=text.slice(0,m.start)+'\n'+text.slice(m.at);
        }
        if(text!==original)updates.push(Object.freeze({ref:index.makeRef(line),source_line:line,
          pbs:row.pbs,beforeText:original,afterText:text}));
      }
    }
    if(path.reason||updates.length)results.push(Object.freeze({title:g.title,headingLine:g.line,
      last:path.last,referenceMax:minEnd,reason:path.reason||'',updates:Object.freeze(updates),reviewRows:Object.freeze(path.reason?g.rows.filter(r=>r.md_line.trim()).map(r=>Object.freeze({source_line:r.source_line,pbs:r.pbs,text:r.md_line})):[])}));
  }
  return Object.freeze(results);
}
