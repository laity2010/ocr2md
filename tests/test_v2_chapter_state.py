"""WP11E: actual F02/lease HTTP and original real-book copies only."""
import json,os,sqlite3,subprocess,tempfile,unittest,sys
from contextlib import closing
from pathlib import Path
from test_v2_edit_lease_http import call,prepare_owned_book,base,B,WAN
from test_v2_owned_edit import structure
from test_v2_owned_lf import evidence

def plan(snapshot):
    return json.loads(subprocess.run(['node','tests/v2-chapter-migration-plan.mjs'],input=json.dumps(snapshot,ensure_ascii=False),text=True,capture_output=True,check=True,timeout=60).stdout)

def inspect(folder):
    before=base.existing_markdown(folder)
    p=plan(before)
    return {k:v for k,v in p.items() if k not in ('changes','chapterChanges')}

class ChapterStateTest(unittest.TestCase):
    def migrate(self,folder):
        before=base.existing_markdown(folder);original=evidence(folder)
        p=plan(before)
        self.assertGreater(p['removed'],0)
        code,lease=call(folder,'edit-acquire')
        self.assertEqual(code,200,lease)
        token=lease['token']
        try:
            payload={'confirm':'commit-v2-owned-md','expectedStructure':structure(folder),
                     'changes':p['changes'],'chapterChanges':p['chapterChanges']}
            # Wrong state must roll back both ALTER TABLE and text changes.
            invalid={**payload,'chapterChanges':[dict(p['chapterChanges'][0],before='[999999]')]+p['chapterChanges'][1:]}
            self.assertEqual(call(folder,'md-commit',token=token,payload=invalid)[0],409)
            self.assertEqual(base.existing_markdown(folder),before)
            self.assertEqual(evidence(folder),original)
            code,result=call(folder,'md-commit',token=token,payload=payload)
            self.assertEqual(code,200,result)
            self.assertEqual(result['changedRows'],len(p['changes']))
            self.assertEqual(result['chapterChangedRows'],len(p['chapterChanges']))
            after=base.existing_markdown(folder)
            self.assertEqual(after['sha256'],p['sourceDigest'])
            self.assertEqual(after['chapterStateSchema'],1)
            self.assertEqual(len(after['chapterStates']),len(p['chapterChanges']))
            self.assertNotEqual(after['revision'],before['revision'])
            self.assertEqual(call(folder,'revision',method='GET')[1]['revision'],after['revision'])
            self.assertEqual(evidence(folder)[:2],original[:2])
            self.assertEqual([r[0] for r in evidence(folder)[2]],[r[0] for r in original[2]])
            reopen=plan(after)
            self.assertEqual(reopen['removed'],0)
            self.assertEqual(reopen['chapterDigest'],p['chapterDigest'])
            self.assertEqual(reopen['sourceDigest'],p['sourceDigest'])
            self.assertEqual(reopen['states'],p['states'])
            self.assertEqual(call(folder,'md-commit',token=token,payload=payload)[0],409)
            self.assertEqual(base.existing_markdown(folder),after)
            # State-only write changes revision but not a single text byte.
            state=after['chapterStates'][0]
            change={'logicalId':state['logicalId'],'before':state['chapterState'],'after':'[]'}
            req={'confirm':'commit-v2-owned-md','expectedStructure':structure(folder),'changes':[],'chapterChanges':[change]}
            self.assertEqual(call(folder,'md-commit',session=B,origin=WAN,payload=req)[0],409)
            self.assertEqual(call(folder,'md-commit',token=token,payload={**req,'chapterChanges':[dict(change,after='[999999]') ]})[0],409)
            self.assertEqual(base.existing_markdown(folder),after)
            code,result=call(folder,'md-commit',token=token,payload=req)
            self.assertEqual(code,200,result)
            self.assertEqual(result['changedRows'],0)
            self.assertEqual(result['chapterChangedRows'],1)
            changed=base.existing_markdown(folder)
            self.assertEqual(changed['markdown'],after['markdown'])
            self.assertNotEqual(changed['revision'],after['revision'])
            undo={**req,'chapterChanges':[dict(change,before='[]',after=change['before'])]}
            self.assertEqual(call(folder,'md-commit',token=token,payload=undo)[0],200)
            self.assertEqual(base.existing_markdown(folder),after)
            # Old payload lacking chapter metadata cannot invalidate anchors.
            old={k:v for k,v in payload.items() if k!='chapterChanges'}
            self.assertEqual(call(folder,'md-commit',token=token,payload=old)[0],409)
            self.assertEqual(base.existing_markdown(folder),after)
            return {k:p[k] for k in ('removed','states','chapters','remainingCommands','sourceDigest')}
        finally:call(folder,'edit-release',token=token)
    def test_fixture(self):
        with tempfile.TemporaryDirectory(prefix='wp11e-sql-') as tmp:
            folder=Path(tmp);prepare_owned_book(folder)
            with closing(sqlite3.connect(folder/base.DB_NAME)) as c:
                lid,old=c.execute('select logical_id,md_block from logical_block order by logical_order limit 1').fetchone()
                marker='<!-- ocr2md:chapter:v1 id="v2:'+str(lid)+':1" independent="0" -->'
                c.execute('update logical_block set md_block=? where logical_id=?',('# 第一章\n\n'+marker+'\n## 第一节\n\n'+old,lid));c.commit()
            print('WP11E_FIXTURE',self.migrate(folder),flush=True)
    def test_real_books(self):
        root=os.environ.get('V2_REAL_CHAPTER_ROOT')
        if not root:self.skipTest('real-book copies not requested')
        for name in ('市场的错误行为','傅科摆'):
            with self.subTest(book=name),tempfile.TemporaryDirectory(prefix='wp11e-real-') as tmp:
                folder=Path(tmp);source=(Path(root)/name/base.DB_NAME).resolve(strict=True)
                with closing(sqlite3.connect(source.as_uri()+'?mode=ro',uri=True)) as old,closing(sqlite3.connect(folder/base.DB_NAME)) as copy:
                    old.backup(copy)
                print('WP11E_REAL',name,self.migrate(folder),flush=True)

if __name__=='__main__':
    if len(sys.argv)>2 and sys.argv[1]=='--inspect':
        print(json.dumps(inspect(Path(sys.argv[2]))))
    else:unittest.main()
