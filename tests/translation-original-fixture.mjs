import {sha256,canonicalRows,canonicalAttributes} from '../ui/translation/original-sentences.js';
export async function sampleSnapshot(suffix='',includeFormula=false,reading=false,extra=0){
 const lines=[['# Heading\n\n','title',''],['> A. B. 😀'+suffix+'\n','text','>'],['<table><tr><td>Text</td></tr></table>\n','table_body','']];
 if(reading){lines[1][0]='> A. B. 😀'+suffix+' with $r_t$ and `code`.\n';lines[2][0]='<table><tr><td>Text</td><td><eq>x</eq></td></tr></table>\n';}
 if(includeFormula)lines.push(['$$x=1$$\n','interline_equation','']);
 for(let i=1;i<=extra;i++)lines.push(['ROW_'+String(i).padStart(3,'0')+' '+('A very long formula $'+('x+'.repeat(14+i%6))+'z$ with useful text. ').repeat(i%3+1)+'\n','text','']);
 const hash=await sha256(lines.map(x=>x[0]).join(''));
 const rows=[],mdLines=[];let number=1,offset=0,block=0;
 for(const [raw,type,level] of lines){
  const body=raw.split('\n')[0],source_line_hash=await sha256(body+'\n'),parts=type==='text'&&raw.startsWith('> A.')?['> A.',raw.slice(4)]:[raw];let from=0;
  for(const [sentence_index,part] of parts.entries()){
   const to=from+part.split('\n')[0].length;
   rows.push({source_document_hash:hash,source_line:number,source_line_hash,sentence_index,from_utf16:from,to_utf16:to,raw:part,type,level,candidates_json:sentence_index===0?'{}':null,review_state:sentence_index===0?(parts.length>1?'agreed':'no_split'):null,adopted_engine:null});from=to;
  }
  for(const [line_offset,text] of raw.split('\n').slice(0,-1).entries()){
   const heading=text.match(/^(#{1,6})(?=\s|$)/),line_type=heading?'title':text.trim()?'text':'blank';
   mdLines.push({source_line:mdLines.length+1,logical_id:block+1,base_blockid:block+1,line_offset,p:0,b:block,s:0,pbs:'p0b'+block+'s0',from:offset,to:offset+text.length+1,textTo:offset+text.length,type,level:line_offset?'':level,line_type,title_level:heading?heading[1].length:null});
   offset+=text.length+1;
  }
  block++;number+=raw.split('\n').length-1;
 }
 return {schema:'ocr2md-sentence-snapshot/v1',source_document_hash:hash,sentence_sha256:await sha256(canonicalRows(rows)),rows,mdLines,mdlineSha256:await sha256(canonicalAttributes({sha256:hash,mdLines}))};
}
