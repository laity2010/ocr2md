"""WP11D real V2 HTTP export from read-only SQL snapshot, isolated files only."""
import hashlib,json,sqlite3,subprocess,tempfile,unittest
from pathlib import Path
from test_v2_edit_lease_http import call,prepare_owned_book,base,PNG
from v2_chapter_export import rewrite,inventory,sha,SCHEMA
from contextlib import closing

REMOTE='https://cdn-mineru.openxlab.org.cn/fixture.png'
LOCAL='a'*24+'.png'
CACHED=sha(REMOTE.encode())[:24]+'.png'
UNUSED='b'*24+'.png'
def seed(folder):
    prepare_owned_book(folder)
    with closing(sqlite3.connect(folder/base.DB_NAME)) as c:
        lid,original=c.execute('select logical_id,md_block from logical_block order by logical_order limit 1').fetchone()
        marker='<!-- ocr2md:chapter:v1 id="v2:'+str(lid)+':1" independent="0" -->'
        text=('前言\n\n# 第一章\n\n![](<./media/'+LOCAL+'>)\n\n'+marker+'\n## 第一节\n\n![]('+REMOTE+')\n\n# 第二章\n\n'
              '![[media/'+LOCAL+'|120]]\n\n<img src="../media/'+LOCAL+'">\n\n'+REMOTE+'\n\n'
              +chr(96)+'![](https://example.test/code.png)'+chr(96)+'\n\n'+original)
        c.execute('update logical_block set md_block=? where logical_id=?',(text,lid))
        # The imported 267-block fixture has unrelated remote OCR images.
        # Keep all PBS / raw evidence and owned-LF structure, isolate the
        # tested document to the explicitly provisioned media and titles.
        c.execute('update logical_block set md_block=? where logical_id!=?',('夹具正文\n\n',lid));c.commit()
    media=folder/'media';media.mkdir()
    for name in (LOCAL,CACHED,UNUSED):(media/name).write_bytes(PNG)
    (media/'.partial.part').write_bytes(b'partial')
    (media/'nested').mkdir();(media/'nested'/'extra.png').write_bytes(PNG)
    return base.existing_markdown(folder)

def payload(snapshot,start='007'):
    request={'snapshot':{k:snapshot[k] for k in ('schema','markdown','segments')},'start':start}
    plan=json.loads(subprocess.run(['node','scripts/v2_chapter_export_plan.mjs'],
        input=json.dumps(request,ensure_ascii=False),text=True,capture_output=True,check=True).stdout)
    return {'confirm':'export-v2-chapters','start':start,'sourceSha256':snapshot['sha256'],
            'boundariesSha256':plan['boundariesSha256']},plan

class TestChapterExport(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.folder=Path(self.tmp.name).resolve();self.snapshot=seed(self.folder)
        self.request,self.plan=payload(self.snapshot)
        self.before=(self.folder/base.DB_NAME).read_bytes()
        code,lease=call(self.folder,'edit-acquire');self.assertEqual(code,200)
        self.token=lease['token']
    def run_export(self,**kw):
        return call(self.folder,'chapter-export',token=self.token,payload={**self.request,**kw})
    def test_export_roundtrip(self):
        f=self.folder;dest=f/'chapters'
        self.assertEqual(call(f,'chapter-export',payload=self.request)[0],409)
        self.assertEqual(call(f,'chapter-export',method='GET')[0],405)
        self.assertEqual(call(f,'chapter-export',token=self.token,payload=self.request,cookie='bad')[0],403)
        self.assertEqual(self.run_export(sourceSha256='0'*64)[0],422)
        self.assertEqual(self.run_export(boundariesSha256='0'*64)[0],422)
        self.assertFalse(dest.exists())
        self.assertEqual(self.plan['files'][0]['name'],'007-第一章.cmd.chapter.md')
        self.assertEqual(self.plan['files'][1]['name'],'008-第二章.cmd.chapter.md')
        code,res=self.run_export();self.assertEqual(code,200,res)
        self.assertEqual(res['mediaCount'],4)
        self.assertEqual(res['chapterCount'],len(self.plan['files']))
        first=(dest/res['files'][0]).read_text()
        second=(dest/res['files'][1]).read_text()
        self.assertTrue(first.startswith('前言\n\n# 第一章'))
        self.assertIn('## 第一节',first);self.assertNotIn('ocr2md:chapter:v1',first)
        self.assertIn('![](<media/'+LOCAL+'>)',first)
        self.assertIn('![](media/'+CACHED+')',first)
        self.assertIn('![[media/'+LOCAL+'|120]]',second)
        self.assertIn('<img src="media/'+LOCAL+'">',second)
        self.assertIn('![](<media/'+CACHED+'>)',second)
        self.assertIn(chr(96)+'![](https://example.test/code.png)'+chr(96),second)
        self.assertEqual((dest/'media'/UNUSED).read_bytes(),PNG)
        self.assertEqual((dest/'media/nested/extra.png').read_bytes(),PNG)
        self.assertFalse((dest/'media/.partial.part').exists())
        self.assertEqual((f/base.DB_NAME).read_bytes(),self.before)
        self.assertEqual((f/'media'/LOCAL).read_bytes(),PNG)
        m=json.loads((dest/'manifest.json').read_text());self.assertEqual(m['schema'],SCHEMA)
        self.assertEqual(self.run_export()[0],200)
        (dest/res['files'][0]).write_text('manual edit')
        code,r=self.run_export();self.assertEqual(code,422,r)
        self.assertEqual((dest/res['files'][0]).read_text(),'manual edit')
        self.assertEqual((f/base.DB_NAME).read_bytes(),self.before)
    def test_missing_media_and_unmanaged_directory(self):
        f=self.folder;dest=f/'chapters'
        (f/'media'/CACHED).unlink()
        code,r=self.run_export();self.assertEqual(code,422,r);self.assertIn('尚未下载',r['error'])
        self.assertFalse(dest.exists())
        (f/'media'/CACHED).write_bytes(PNG)
        dest.mkdir();(dest/'user.md').write_text('do not touch')
        self.assertEqual(self.run_export()[0],422)
        self.assertEqual((dest/'user.md').read_text(),'do not touch')
    def test_symlink_and_traversal(self):
        f=self.folder;dest=f/'chapters'
        (f/'media'/'link.png').symlink_to(f/base.DB_NAME)
        self.assertEqual(self.run_export()[0],422);self.assertFalse(dest.exists())
        with self.assertRaises(ValueError):rewrite('![](media/../secret.png)',{})
        self.assertEqual(rewrite('~~~\n![](https://example.test/code.png)\n~~~\n',{}),'~~~\n![](https://example.test/code.png)\n~~~\n')

if __name__=='__main__':unittest.main()
