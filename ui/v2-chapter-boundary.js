/** WP11E. V2 adapter of Main chapterAssignments/chapterStartFormat.
 * Only the current common MD Line index is authoritative.
 * The .cmd.chapter.md naming follows Main wcp-chapter-files.js.
 * No editable chapter document or table is created here.
 */
// A typed start such as "00", "0000", or "007" defines both the numeric
// starting point and the exact minimum width of the exported filenames.
// Numeric callers retain the historical 3-digit default.
export function chapterStartFormat(value=0){
  const text=typeof value==='number'?String(value).padStart(3,'0'):value;
  if(typeof text!=='string'||!/^\d{1,5}$/.test(text))
    throw Error('Invalid starting chapter number');
  const number=Number(text);
  if(!Number.isSafeInteger(number)||number<0||number>99999)
    throw Error('Invalid starting chapter number');
  return {text,number,width:text.length};
}
function fileName(title,number,width){
  const slug=title.normalize('NFKD').replace(/\p{Mark}/gu,'')
    .replace(/[^\p{Letter}\p{Number}]+/gu,'-')
    .replace(/^-+|-+$/g,'').slice(0,72).replace(/-+$/,'')||'chapter';
  return `${String(number).padStart(width,'0')}-${slug}.md`;
}

/** Calculate only chapter association; safe to use every time AG refreshes. */
export function chapterAssignments(rows,startNumber=0){
  const {number,width}=chapterStartFormat(startNumber);
  const chapters=[];
  for(const [index,row] of rows.entries()){
    if(index===0||row.independent){
      chapters.push({id:row.id,title:row.title,file:fileName(row.title,number+chapters.length,width),
        firstHeadingIndex:index});
    }
    row.chapterFile=chapters.at(-1).file;
  }
  return chapters;
}


const markerPattern=/^<!-- ocr2md:chapter:v1 id="v2:(\d+):(\d+)" independent="([01])" -->$/u;
export const legacyChapterMarker=(index,row)=>{
  const previous=index.atSourceLine(row.source_line-1);
  if(!previous||previous.logical_id!==row.logical_id)return null;
  const match=markerPattern.exec(previous.md_line);
  return match&&Number(match[1])===row.logical_id?
    {row:previous,serial:Number(match[2]),independent:match[3]==='1'}:null;
};
export function projectChapterBoundaries(index,start='000',state=null){
  if(!index?.rows||!index.makeRef)throw Error('章节定界需要当前 MD Line 索引');
  const unchecked=state===null?null:new Set(state.map(r=>r.logicalId+'/'+r.lineOffset));
  const titles=index.rows.filter(row=>row.line_type==='title').map((row,i)=>{
    const saved=state===null?legacyChapterMarker(index,row):null;
    return {...row,id:row.logical_id+'/'+row.line_offset,
      title:row.md_line.replace(/^#{1,6}\s*/u,'').replace(/\s+#+\s*$/u,'').trim(),
      independent:i===0||(unchecked?!unchecked.has(row.logical_id+'/'+row.line_offset):saved?.independent!==false),
      chapter_first:i===0,chapter_ref:index.makeRef(row.source_line)};
  });
  const chapters=chapterAssignments(titles,start);
  const named=file=>file.replace(/\.md$/,'.cmd.chapter.md');
  for(const row of titles)row.chapterFile=named(row.chapterFile);
  const byLine=new Map(titles.map(r=>[r.source_line,Object.freeze(r)]));
  return Object.freeze({titles:Object.freeze(titles),
    chapters:Object.freeze(chapters.map(c=>Object.freeze({...c,file:named(c.file),
      source_line:titles[c.firstHeadingIndex].source_line}))),
    rows:Object.freeze(index.rows.map(row=>byLine.get(row.source_line)||row))});
}
/** Same chapter boundaries and filenames as AG, without internal markers.
 * Retain pre-title material, other content and exact LF boundaries. */
export function planChapterFiles(index,source,start='000',state=null){
  if(typeof source!=='string'||index.rows.map(r=>r.md_line+'\n').join('')!==source)
    throw Error('章节正文与当前 MD Line 不一致');
  const projection=projectChapterBoundaries(index,start,state);
  if(!projection.chapters.length)throw Error('文档没有章节标题');
  const markers=new Set(state===null?projection.titles.map(row=>legacyChapterMarker(index,row)?.row.source_line).filter(Boolean):[]);
  const chapters=projection.chapters;
  const files=chapters.map((chapter,i)=>{
    const from=i===0?1:chapter.source_line;
    const to=chapters[i+1]?.source_line??index.rows.length+1;
    return {name:chapter.file,content:index.rows.slice(from-1,to-1)
      .filter(row=>!markers.has(row.source_line)).map(row=>row.md_line+'\n').join('')};
  });
  return {boundaries:chapters.map(c=>[c.source_line,c.file]),files};
}
