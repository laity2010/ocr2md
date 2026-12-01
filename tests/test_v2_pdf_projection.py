from pathlib import Path
import base64,hashlib,json,shutil,sqlite3,sys,tempfile,unittest
from contextlib import closing
sys.path.insert(0,str(Path(__file__).parents[1]/'scripts'))
import v2_mineru_base as v
from v2_pdf_projection import PDFProjectionError,valid_bbox,project_pdf
FIXTURE=Path(__file__).parents[1]/'packages/minerujson-md/fixtures/buffetts-alpha.mineru.json'
class PdfProjectionTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory(prefix='wp-pdf-v2-')
  self.folder=Path(self.temp.name);(self.folder/'minerujson').mkdir();shutil.copy(FIXTURE,self.folder/'minerujson'/FIXTURE.name)
  v.new_book(self.folder)
 def tearDown(self):self.temp.cleanup()
 def test_original_22_pages_267_mapped_and_pbs_immutable_original(self):
  m=v.existing_pdf_map(self.folder)
  self.assertEqual((m['pageCount'],m['mappedCount'],m['logicalCount']),(22,267,267))
  self.assertEqual(len(m['unmappedLogicalIds']),0)
  self.assertEqual(m['covers'][0]['pbs'],'p0b0s0')
  self.assertEqual(m['covers'][-1]['pbs'],'p21b20s0')
  self.assertEqual(len({c['pbs'] for c in m['covers']}),267)
  self.assertTrue(all(valid_bbox(c['bbox'],c['pageSize']) for c in m['covers']))
  with closing(sqlite3.connect(self.folder/v.DB_NAME)) as db:
   self.assertEqual({r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}, {'mineru_base','logical_block'})
 def test_formula_blocks_are_exact_original_raw_path_evidence(self):
  from v2_md_block import raw_at
  dbpath=self.folder/v.DB_NAME
  digest=hashlib.sha256(dbpath.read_bytes()).hexdigest()
  result=v.existing_pdf_map(self.folder)
  with closing(sqlite3.connect(dbpath)) as db:
   db.row_factory=sqlite3.Row
   originals={r['logical_id']:r for r in db.execute('SELECT l.logical_id,l.base_blockid,l.raw_path,b.block_json,b.page_index FROM logical_block l JOIN mineru_base b ON b.blockid=l.base_blockid')}
   count=0
   for item in result['formulaBlocks']:
    row=originals[item['block_id']]
    self.assertEqual(item['base_blockid'],row['base_blockid'])
    self.assertEqual(item['block_json'],raw_at(row['block_json'],row['raw_path']))
    self.assertEqual(item['global_page'],row['page_index'])
    self.assertEqual(item['page_size_json'],result['pageSizes'][row['page_index']])
    count+=sum(span.get('type') in ('inline_equation','interline_equation') for line in item['block_json']['lines'] for span in line['spans'])
   self.assertEqual(count,42)
  self.assertEqual(hashlib.sha256(dbpath.read_bytes()).hexdigest(),digest)
  # Moving a logical block to another PBS must not change formula evidence.
  item=result['formulaBlocks'][0]
  with closing(sqlite3.connect(dbpath)) as db:
   db.execute("UPDATE logical_block SET md_block='edited',block_type='text' WHERE logical_id=?",(item['block_id'],));db.commit()
  self.assertEqual(v.existing_pdf_map(self.folder)['formulaBlocks'],result['formulaBlocks'])
 def test_parent_child_cross_page_does_not_move_cover(self):
  before=v.existing_pdf_map(self.folder)
  first=before['covers'][0];last=before['covers'][-1]
  with closing(sqlite3.connect(self.folder/v.DB_NAME)) as db:
   db.execute('UPDATE logical_block SET p=0,b=0,s=1,parent_id=? WHERE logical_id=?',
              (first['logicalId'],last['logicalId']))
   db.commit()
  after=v.existing_pdf_map(self.folder)
  child=next(c for c in after['covers'] if c['logicalId']==last['logicalId'])
  self.assertEqual(child['pbs'],'p0b0s1')
  self.assertEqual(child['physicalPageIndex'],21)
  self.assertEqual(child['bbox'],last['bbox'])
  self.assertEqual(child['rootLogicalId'],first['logicalId'])
 def test_empty_and_type_changes_do_not_replace_coordinates(self):
  initial=v.existing_pdf_map(self.folder);block=initial['covers'][0]
  with closing(sqlite3.connect(self.folder/v.DB_NAME)) as db:
   db.execute("UPDATE logical_block SET md_block='',block_type='table' WHERE logical_id=?",(block['logicalId'],));db.commit()
  modified=next(c for c in v.existing_pdf_map(self.folder)['covers'] if c['logicalId']==block['logicalId'])
  self.assertTrue(modified['empty']);self.assertEqual(modified['bbox'],block['bbox'])
 def test_multivolume_source_identity_offsets_and_no_pbs_rewrite(self):
  with tempfile.TemporaryDirectory() as d:
   folder=Path(d);(folder/'minerujson').mkdir()
   original=json.loads(FIXTURE.read_text())
   pages=original['pdf_info']
   counts=[200,200,200,2]
   offset=0
   for volume,count in enumerate(counts):
    # Sparse OCR evidence: preserve blank pages in the offset count.
    info=[{'page_idx':i,'page_size':[600,800],'para_blocks':[],'preproc_blocks':[],'discarded_blocks':[]} for i in range(count)]
    for i in (0,count-1):
     info[i]=json.loads(json.dumps(pages[0]))
     info[i]['page_idx']=i
    doc={**original,'pdf_info':info}
    (folder/'minerujson'/f'MinerU_book__2026113007042{volume}.json').write_text(json.dumps(doc))
    offset+=count
   (folder/'book.pdf').write_bytes(b'%PDF-1.4\\n%%EOF\\n')
   v.new_book(folder)
   dbpath=folder/v.DB_NAME;before=dbpath.read_bytes()
   m=v.existing_pdf_map(folder)
   self.assertEqual(m['pageCount'],602)
   self.assertEqual([x['pageOffset'] for x in m['sourceVolumes']],[0,200,400,600])
   self.assertEqual({c['physicalPageIndex'] for c in m['covers']},{0,199,200,399,400,599,600,601})
   for c in m['covers']:
    volume=next(x for x in m['sourceVolumes'] if x['sourcePath']==c['sourcePath'])
    self.assertEqual(c['physicalPageIndex'],volume['pageOffset']+c['sourcePageIndex'])
    self.assertTrue(c['pbs'].startswith('p'+str(c['sourcePageIndex'])+'b'))
   self.assertEqual(dbpath.read_bytes(),before)
   (folder/'book.pdf').rename(folder/'wrong.pdf')
   with self.assertRaises(v.BaseError):v.existing_pdf_map(folder)
   (folder/'wrong.pdf').rename(folder/'book.pdf')
   with closing(sqlite3.connect(dbpath)) as db:
    db.execute("UPDATE mineru_base SET source_sha256='wrong' WHERE blockid=1");db.commit()
   with self.assertRaises(v.BaseError):v.existing_pdf_map(folder)
 def test_missing_pdf_reported_not_fake_pdf(self):
  with self.assertRaisesRegex(v.BaseError,'没有'):
   v.open_verified_pdf(self.folder)
 def test_single_pdf_file_and_reject_symlink_and_multiple(self):
  (self.folder/'original.pdf').write_bytes(b'%PDF-1.4\n%%EOF\n')
  pdf,size=v.open_verified_pdf(self.folder)
  with pdf:self.assertEqual(pdf.read(5),b'%PDF-')
  (self.folder/'extra.pdf').write_bytes(b'%PDF-1.4\n%%EOF\n')
  with self.assertRaisesRegex(v.BaseError,'多个'):v.open_verified_pdf(self.folder)
  (self.folder/'extra.pdf').unlink();(self.folder/'original.pdf').unlink()
  (self.folder/'original.pdf').symlink_to(FIXTURE)
  with self.assertRaisesRegex(v.BaseError,'符号链接'):v.open_verified_pdf(self.folder)
 def test_invalid_original_bbox_not_drawn(self):
  with closing(sqlite3.connect(self.folder/v.DB_NAME)) as db:
   row=db.execute('SELECT base_blockid FROM logical_block ORDER BY logical_order LIMIT 1').fetchone()
   db.execute('UPDATE mineru_base SET bbox_json=? WHERE blockid=?',('[9999,0,10000,1]',row[0]));db.commit()
  m=v.existing_pdf_map(self.folder)
  self.assertEqual(m['mappedCount'],266);self.assertEqual(len(m['unmappedLogicalIds']),1)
 def test_authored_pdf_mapping_never_touches_files(self):
  original=(self.folder/'minerujson'/FIXTURE.name).read_bytes()
  first=v.existing_pdf_map(self.folder);second=v.existing_pdf_map(self.folder)
  self.assertEqual(first,second)
  self.assertEqual((self.folder/'minerujson'/FIXTURE.name).read_bytes(),original)
if __name__=='__main__':unittest.main()
