import {readFileSync} from 'node:fs';
import {Text} from '@codemirror/state';
import {createHash} from 'node:crypto';
import {composeBlockSource,logicalTextRows} from '../ui/v2-block-source.js';
import {migrateChapterSnapshot,stateToRows} from '../ui/v2-chapter-state.js';
import {createMdLineIndex} from '../ui/v2-md-line-index.js';
import {planChapterFiles} from '../ui/v2-chapter-boundary.js';
const snapshot=JSON.parse(readFileSync(0,'utf8'));
const initial=composeBlockSource(snapshot),migration=migrateChapterSnapshot(initial,snapshot);
const {created,raw,state,removed}=migration;
const rows=stateToRows(logicalTextRows(created.source,created.blocks),state);
const changes=[],chapterChanges=[];
for(const [i,row] of rows.entries()){
 const old=raw[i];
 if(row.logicalId!==old.logicalId)throw Error('migration identity changed');
 if(row.markdownText!==old.markdownText)changes.push({logicalId:row.logicalId,before:old.markdownText,after:row.markdownText});
 if(row.chapterState!==old.chapterState)chapterChanges.push({logicalId:row.logicalId,before:old.chapterState,after:row.chapterState});
}
const index=createMdLineIndex(Text.of(created.source.split('\n')),created.blocks);
const files=planChapterFiles(index,created.source,'000',state).files;
const digest=source=>createHash('sha256').update(source).digest('hex');
process.stdout.write(JSON.stringify({removed,states:state.length,changes,chapterChanges,chapters:files.length,chapterDigest:digest(JSON.stringify(files)),sourceDigest:digest(created.source),remainingCommands:(created.source.match(/ocr2md:chapter:v1/g)||[]).length}));
