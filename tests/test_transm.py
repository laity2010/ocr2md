"""Real SQLite and authorized directory fixtures for WP06A."""
import copy
import io
import json
import sqlite3
import sys
import tempfile
import types
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit, urlencode

import importlib.util
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT.parent/'lab-translation/tests'))
from test_translation_preparation import runtime as preparation, snapshot, whole_plans, plan
spec=importlib.util.spec_from_file_location('transm_test_backend',ROOT/'scripts/lab_backend/__init__.py',submodule_search_locations=[str(ROOT/'scripts/lab_backend')])
runtime=importlib.util.module_from_spec(spec);sys.modules[spec.name]=runtime;spec.loader.exec_module(runtime)
from transm_test_backend import transm

sys.path.insert(0,str(ROOT.parent/'lab-frame/scripts'))
import frame_workspace_io as common

class TransmTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.folder=Path(self.tmp.name);self.path=self.folder/runtime.DB_NAME
        self.trans=self.folder/'trans';self.trans.mkdir()
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('CREATE TABLE sentence(id INTEGER, raw TEXT)')
            db.execute("INSERT INTO sentence VALUES(1,'UPSTREAM KEEP')")
            db.commit()
        self.install_source('Alpha $x$ words. Another sentence.\nSecond line.\n')
    def install_source(self,md,replace=False):
        plans=whole_plans(md)
        if md.startswith('Alpha'):
            plans[0]=plan([md.index('.')+1],'agreed')
        self.snap=snapshot(md,plans=plans)
        if replace:
            # Only in the temporary test fixture: simulate a future authorised
            # upstream/translation refresh. Production WP06A never does this.
            with closing(sqlite3.connect(self.path)) as db:
                db.execute('DROP TABLE translation');db.commit()
        preparation.initialize(self.folder,self.snap['source_document_hash'],self.snap['sentence_sha256'],lambda:self.snap)
        self.table=preparation.read_saved(self.folder,lambda:self.snap)
        (self.trans/'sentences.json').write_bytes(runtime.input_bytes(self.table))
        self.task=json.loads((self.trans/'sentences.json').read_bytes())
        self.index=transm.source_index(self.table)
    def read_preparation(self):
        try:return preparation.read_saved(self.folder,lambda:self.snap)
        except preparation.TranslationError as e:raise runtime.TranslationError(e.code,str(e)) from e
    def answer(self,ai,keys=None,suffix=''):
        keys=list(self.index) if keys is None else keys
        data={k:self.task[k] for k in ('schema','task_id','source_sha256','sentence_sha256','target_language')}
        data.update(AI_ID=ai,results=[{'source_line':k[0],'sentence_index':k[1],
            'corrected':self.index[k][0]['text'],'translated':self.index[k][0]['text']+suffix} for k in keys])
        return data
    def put(self,ai,data=None):
        (self.trans/(ai+'.json')).write_text(json.dumps(data if data is not None else self.answer(ai),ensure_ascii=False),encoding='utf-8')
    def preview(self,mode='incremental'):
        return transm.import_results(self.folder,self.read_preparation,common,mode)
    def apply(self,mode='incremental',preview=None):
        p=preview or self.preview(mode)
        return transm.import_results(self.folder,self.read_preparation,common,mode,p['plan_sha256'])
    def load(self):
        return transm.load_results(self.folder,self.read_preparation)
    def upstream(self):
        with closing(sqlite3.connect(self.path)) as db:
            return db.execute('SELECT * FROM sentence').fetchall(),db.execute('SELECT * FROM translation ORDER BY source_line,sentence_index').fetchall()
    def test_authoritative_attributes_reject_drift_and_preserve_history(self):
        self.put('gpt');self.apply()
        before=self.path.read_bytes()
        result=self.load()
        self.assertEqual(result['mdLines'],self.table['mdLines'])
        self.assertEqual(result['mdlineSha256'],self.table['mdlineSha256'])
        for key in ('mdLines','mdlineSha256'):
            bad=copy.deepcopy(self.table);bad.pop(key)
            with self.assertRaises(runtime.TranslationError):
                transm.load_results(self.folder,lambda:bad)
        bad=copy.deepcopy(self.table);bad['rows'][0]['type']='unknown'
        with self.assertRaises(runtime.TranslationError):
            transm.load_results(self.folder,lambda:bad)
        self.assertEqual(self.path.read_bytes(),before)

    def test_preview_and_incremental_full_and_no_file_deletion(self):
        self.assertEqual(self.load()['state'],'missing')
        before=self.path.read_bytes();source=self.upstream()
        self.assertEqual(self.preview()['inserted'],0)
        self.assertEqual(self.apply()['table_exists'],False)
        self.assertEqual(self.path.read_bytes(),before)
        first=list(self.index)[0]
        self.put('gpt',self.answer('gpt',[first]))
        self.put('muse')
        files={p.name:p.read_bytes() for p in self.trans.iterdir()}
        p=self.preview();self.assertEqual(p['inserted'],len(self.index)+1)
        self.assertEqual(self.path.read_bytes(),before)
        a=self.apply(preview=p);self.assertEqual(a['state'],'imported')
        loaded=self.load()
        self.assertEqual(len(loaded['rows']),len(self.index)+1)
        self.assertEqual(loaded['source_rows'],[{k:r[k] for k in ('source_line','sentence_index','raw','protected','translatable','type','level')} for r in self.table['rows']])
        self.assertEqual(''.join(r['raw'] for r in loaded['source_rows']),'Alpha $x$ words. Another sentence.\nSecond line.\n')
        self.assertEqual(self.upstream(),source)
        self.assertEqual({p.name:p.read_bytes() for p in self.trans.iterdir()},files)
        self.put('gpt',self.answer('gpt',suffix=' NEW'))
        p=self.preview();self.assertEqual((p['inserted'],p['updated'],p['skipped']),(len(self.index)-1,0,len(self.index)+1))
        self.apply(preview=p);old=[r for r in self.load()['rows'] if r['AI_ID']=='gpt' and (r['source_line'],r['sentence_index'])==first][0]
        self.assertFalse(old['translated'].endswith(' NEW'))
        p=self.preview('full');self.assertGreater(p['updated'],0)
        self.apply('full',p)
        self.assertTrue(all(r['translated'].endswith(' NEW') for r in self.load()['rows'] if r['AI_ID']=='gpt'))
        (self.trans/'muse.json').unlink()
        self.apply('full')
        self.assertEqual(len(self.load()['rows']),len(self.index)*2,'missing answer file never deletes prior results')
        before=self.path.read_bytes();self.assertEqual(self.apply()['inserted'],0);self.assertEqual(self.path.read_bytes(),before)
        self.assertEqual(self.upstream(),source)
    def test_source_metadata_preserves_upstream_types_and_levels_read_only(self):
        md='# Heading\n> Caption text.\n>> Table content.\n> Note text.\n'
        self.snap=snapshot(md,types=['title','table_caption','table_body','table_footnote'])
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('DROP TABLE translation');db.commit()
        preparation.initialize(self.folder,self.snap['source_document_hash'],self.snap['sentence_sha256'],lambda:self.snap)
        self.table=preparation.read_saved(self.folder,lambda:self.snap)
        (self.trans/'sentences.json').write_bytes(runtime.input_bytes(self.table))
        self.task=json.loads((self.trans/'sentences.json').read_bytes())
        self.index=transm.source_index(self.table)
        self.put('gpt');self.apply()
        before=self.path.read_bytes();loaded=self.load()
        self.assertEqual([(r['type'],r['level']) for r in loaded['source_rows']],
                         [('title',''),('table_caption','>'),('table_body','>>'),('table_footnote','>')])
        self.assertEqual(self.path.read_bytes(),before)
        self.assertEqual(set(loaded['rows'][0]),set(transm.ALL_FIELDS))

    def test_changed_raw_and_mdline_context_keep_history(self):
        self.put('gpt');self.apply()
        old=self.index.copy();old_answer=self.answer('gpt')
        self.install_source('Alpha $y$ words. Another sentence.\nSecond line.\n',replace=True)
        changed=[k for k in self.index if self.index[k][1]!=old[k][1]]
        self.assertEqual(len(changed),2,'both sentences on changed MDLine become stale even with identical masked text')
        self.assertEqual([self.index[k][0]['text'] for k in changed],[old[k][0]['text'] for k in changed])
        loaded=self.load();self.assertEqual(len(loaded['stale_rows']),2);self.assertEqual(len(loaded['rows']),len(self.index)-2)
        self.assertEqual(self.preview()['rejected_files'],1,'old-task answer rejected')
        self.put('gpt');p=self.preview()
        self.assertEqual(p['changed_fingerprint'],2);self.assertEqual(p['inserted'],2);self.assertEqual(p['skipped'],len(self.index)-2)
        self.apply(preview=p);loaded=self.load()
        self.assertEqual(len(loaded['rows']),len(self.index));self.assertEqual(len(loaded['stale_rows']),2)
        self.assertEqual({r['task_id'] for r in loaded['stale_rows']},{old_answer['task_id']})
    def test_bad_file_rejected_atomically_valid_other_file_imported(self):
        self.put('good')
        duplicate=self.answer('duplicate');duplicate['results'].append(duplicate['results'][0]);self.put('duplicate',duplicate)
        invalid=self.answer('invalid');invalid['results'][0]['translated']='no placeholder';self.put('invalid',invalid)
        wrong=self.answer('wrong');wrong['task_id']='0'*64;self.put('wrong',wrong)
        named=self.answer('other');self.put('named',named)
        (self.trans/'broken.json').write_text('{"x":1,"x":2}')
        (self.trans/'incomplete.json').write_text('{')
        self.put('empty',self.answer('empty',[]))
        before=self.upstream();p=self.preview()
        self.assertEqual(p['rejected_files'],7);self.assertEqual(p['inserted'],len(self.index))
        self.apply(preview=p)
        self.assertEqual({r['AI_ID'] for r in self.load()['rows']},{'good'});self.assertEqual(self.upstream(),before)
    def test_plan_drift_source_mismatch_and_links_no_write(self):
        self.put('gpt');p=self.preview();before=self.path.read_bytes()
        self.put('gpt',self.answer('gpt',suffix=' different'))
        with self.assertRaises(runtime.TranslationError):self.apply(preview=p)
        self.assertEqual(self.path.read_bytes(),before)
        task=self.trans/'sentences.json';task.write_text('{}')
        with self.assertRaises(runtime.TranslationError):self.preview()
        self.assertEqual(self.path.read_bytes(),before)
        task.unlink();target=self.folder/'outside.json';target.write_bytes(runtime.input_bytes(self.table));task.symlink_to(target)
        with self.assertRaises(runtime.TranslationError):self.preview()
        self.assertEqual(self.path.read_bytes(),before)
        task.unlink();task.write_bytes(target.read_bytes())
        # Hard-linked answer must not be accepted.
        import os
        external=self.folder/'external.json';external.write_text(json.dumps(self.answer('linked')))
        os.link(external,self.trans/'linked.json')
        p=self.preview();self.assertEqual(p['rejected_files'],1)
        self.assertEqual(self.path.read_bytes(),before)
    def test_existing_unsafe_schema_or_trigger_rejected(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('CREATE TABLE transm(x)');db.commit()
        before=self.path.read_bytes()
        with self.assertRaises(runtime.TranslationError):self.preview()
        self.assertEqual(self.path.read_bytes(),before)
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('DROP TABLE transm');db.execute(transm.DDL)
            db.execute("CREATE TRIGGER bad AFTER INSERT ON transm BEGIN DELETE FROM sentence; END");db.commit()
        before=self.path.read_bytes();self.put('gpt')
        with self.assertRaises(runtime.TranslationError):self.preview()
        self.assertEqual(self.path.read_bytes(),before)
    def test_stale_translation_protected_and_write_rollback(self):
        self.put('gpt');p=self.preview();before=self.path.read_bytes()
        with patch.object(transm,'stored_rows',side_effect=[(False,[]),(True,[])]):
            with self.assertRaises(runtime.TranslationError):self.apply(preview=p)
        self.assertEqual(self.path.read_bytes(),before)
        self.snap=snapshot('Changed upstream.\n')
        with self.assertRaises(runtime.TranslationError):self.preview()
        self.assertEqual(self.path.read_bytes(),before)
    def test_adoption_legacy_read_only_migration_and_independent_flags(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.execute(transm.DDL);db.commit()
        self.put('gpt');self.put('muse');self.apply()
        before=self.path.read_bytes();source=self.upstream();files={p.name:p.read_bytes() for p in self.trans.iterdir()}
        loaded=self.load();self.assertEqual(self.path.read_bytes(),before)
        self.assertTrue(all(r['adopted_corrected']==r['adopted_translated']==0 for r in loaded['rows']))
        r=loaded['rows'][0]
        def change(field,ai):
            return {**{k:r[k] for k in ('source_line','sentence_index','fingerprint')},'field':field,'AI_ID':ai}
        def save(rev,changes):
            return transm.save_adoptions(self.folder,self.read_preparation,rev,changes)
        rev=loaded['adoption_revision']
        # Invalid and no-op saves do not migrate the old schema.
        self.assertEqual(save(rev,[change('adopted_corrected',None)])['updated'],0)
        self.assertEqual(self.path.read_bytes(),before)
        with self.assertRaises(runtime.TranslationError):save(rev,[change('adopted_corrected','missing')])
        self.assertEqual(self.path.read_bytes(),before)
        ack=save(rev,[change('adopted_corrected','gpt'),change('adopted_translated','muse')])
        self.assertEqual(ack['updated'],2)
        after=self.load();self.assertEqual(after['adoption_revision'],ack['adoption_revision'])
        self.assertNotEqual(rev,ack['adoption_revision'])
        def flags(v):
            return {x['AI_ID']:(x['adopted_corrected'],x['adopted_translated']) for x in v['rows'] if (x['source_line'],x['sentence_index'])==(r['source_line'],r['sentence_index'])}
        self.assertEqual(flags(after),{'gpt':(1,0),'muse':(0,1)})
        self.assertEqual([{k:x[k] for k in transm.FIELDS} for x in after['rows']],[{k:x[k] for k in transm.FIELDS} for x in loaded['rows']])
        frozen=self.path.read_bytes()
        with self.assertRaises(runtime.TranslationError):save(rev,[change('adopted_corrected',None)])
        with self.assertRaises(runtime.TranslationError):save(ack['adoption_revision'],[change('adopted_corrected',None),change('adopted_corrected','muse')])
        self.assertEqual(self.path.read_bytes(),frozen)
        save(ack['adoption_revision'],[change('adopted_corrected','muse')])
        self.assertEqual(flags(self.load()),{'gpt':(0,0),'muse':(1,1)})
        unchanged=self.path.read_bytes()
        self.assertEqual(self.preview('incremental')['reset_adoptions'],0)
        self.apply('incremental');self.assertEqual(flags(self.load()),{'gpt':(0,0),'muse':(1,1)})
        p=self.preview('full');self.assertEqual(p['updated'],0);self.assertEqual(p['reset_adoptions'],2)
        self.assertEqual(self.path.read_bytes(),unchanged)
        # A different choice after preview invalidates the reset plan.
        save(self.load()['adoption_revision'],[change('adopted_corrected','gpt')])
        before_drift=self.path.read_bytes()
        with self.assertRaises(runtime.TranslationError):self.apply('full',p)
        self.assertEqual(self.path.read_bytes(),before_drift)
        p=self.preview('full');self.assertEqual(p['reset_adoptions'],2)
        with closing(sqlite3.connect(self.path)) as db:before_rows=transm.stored_rows(db)[1]
        with patch.object(transm,'stored_rows',side_effect=[(True,before_rows),(True,[])]):
            with self.assertRaises(runtime.TranslationError):self.apply('full',p)
        self.assertEqual(self.path.read_bytes(),before_drift)
        self.assertEqual(self.apply('full',p)['reset_adoptions'],2)
        self.assertEqual(flags(self.load()),{'gpt':(0,0),'muse':(0,0)})
        self.assertEqual(self.preview('full')['reset_adoptions'],0)
        self.assertEqual(self.apply('full')['updated'],0)
        self.put('muse',self.answer('muse',suffix=' NEW'))
        save(self.load()['adoption_revision'],[change('adopted_corrected','muse'),change('adopted_translated','muse')])
        self.apply('full');self.assertEqual(flags(self.load()),{'gpt':(0,0),'muse':(0,0)})
        self.assertEqual(self.upstream(),source)
        self.assertEqual((self.trans/'sentences.json').read_bytes(),files['sentences.json'])
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute("SELECT sql FROM sqlite_master WHERE name='transm'").fetchone()[0],transm.DDL_FLAGS)
            self.assertEqual({x[0] for x in db.execute("SELECT name FROM sqlite_master WHERE type='table'")},{'sentence','translation','transm'})
            transm.authorize(db,adoption=True)
            for sql in ["UPDATE transm SET corrected='bad'","DELETE FROM transm","UPDATE sentence SET raw='bad'","ALTER TABLE transm ADD COLUMN evil INT"]:
                with self.assertRaises(sqlite3.DatabaseError):db.execute(sql)
    def test_adoption_stale_and_atomic_batch_rejected(self):
        self.put('gpt');self.put('muse');self.apply()
        old=self.load();r=old['rows'][0]
        change={**{k:r[k] for k in ('source_line','sentence_index','fingerprint')},'field':'adopted_corrected','AI_ID':'gpt'}
        before=self.path.read_bytes()
        with self.assertRaises(runtime.TranslationError):
            transm.save_adoptions(self.folder,self.read_preparation,old['adoption_revision'],[change,{**change,'source_line':9999}])
        self.assertEqual(self.path.read_bytes(),before)
        self.install_source('Alpha $y$ words. Another sentence.\nSecond line.\n',replace=True)
        fresh=self.load();before=self.path.read_bytes()
        with self.assertRaises(runtime.TranslationError):transm.save_adoptions(self.folder,self.read_preparation,fresh['adoption_revision'],[change])
        self.assertEqual(self.path.read_bytes(),before)

    def test_full_reset_current_only_preserves_historical_and_missing_answers(self):
        self.put('gpt');self.put('muse');self.apply()
        old=self.load();first=old['rows'][0]
        key={k:first[k] for k in ('source_line','sentence_index','fingerprint')}
        transm.save_adoptions(self.folder,self.read_preparation,old['adoption_revision'],[{**key,'field':'adopted_corrected','AI_ID':'gpt'}])
        self.install_source('Alpha $y$ words. Another sentence.\nSecond line.\n',replace=True)
        self.put('gpt');self.put('muse');self.apply('full')
        loaded=self.load();current=next(r for r in loaded['rows'] if r['source_line']==first['source_line'])
        k={f:current[f] for f in ('source_line','sentence_index','fingerprint')}
        transm.save_adoptions(self.folder,self.read_preparation,loaded['adoption_revision'],[{**k,'field':'adopted_corrected','AI_ID':'muse'},{**k,'field':'adopted_translated','AI_ID':'gpt'}])
        (self.trans/'muse.json').unlink()
        before=self.load();upstream=self.upstream();files={f.name:f.read_bytes() for f in self.trans.iterdir()}
        p=self.preview('full');self.assertEqual(p['updated'],0);self.assertEqual(p['reset_adoptions'],2)
        self.apply('full',p);after=self.load()
        self.assertEqual(after['stale_rows'],before['stale_rows'])
        self.assertTrue(any(r['adopted_corrected'] for r in after['stale_rows']))
        self.assertTrue(all(r['adopted_corrected']==r['adopted_translated']==0 for r in after['rows']))
        self.assertEqual([{k:r[k] for k in transm.FIELDS} for r in before['rows']],[{k:r[k] for k in transm.FIELDS} for r in after['rows']])
        self.assertEqual(self.upstream(),upstream);self.assertEqual({f.name:f.read_bytes() for f in self.trans.iterdir()},files)

    def test_public_read_port_and_retirement_gate(self):
        with patch.object(runtime,'public_get',return_value=(200,self.table)) as get:
            self.assertEqual(runtime.public_preparation(self.folder,'cookie'),self.table)
            self.assertTrue(get.call_args.args[0].startswith('/labs/lab-translation/api/translation/load?workspace='))
            self.assertEqual(get.call_args.args[1],'cookie')
        for response in [(404,None),(200,{'owner':'lab-transm','state':'retired'}),(410,{'owner':'other','state':'retired'})]:
            with patch.object(runtime,'public_get',return_value=response):
                with self.assertRaises(runtime.TranslationError):runtime.assert_owner('cookie')
        with patch.object(runtime,'public_get',return_value=(410,{'owner':'lab-transm','state':'retired'})):
            runtime.assert_owner('cookie')
        self.assertEqual(runtime.input_bytes(self.table),preparation.input_bytes(self.table))
    def test_http_real_operations_origin_cookie_and_fields(self):
        self.put('gpt')
        def call(operation,method='POST',origin='https://allowed',cookie='valid',payload=None,query=None):
            p=payload if payload is not None else {'workspace':str(self.folder),'mode':'incremental'}
            body=json.dumps(p).encode();out=[]
            h=types.SimpleNamespace(command=method,headers={'Origin':origin,'Cookie':cookie,'Content-Length':str(len(body))},rfile=io.BytesIO(body),respond=lambda code,body,*_:out.append((code,json.loads(body))))
            def roots(value):
                if value!='valid':raise runtime.TranslationError(403,'denied')
                return [self.folder]
            port=types.SimpleNamespace(ALLOWED_ORIGINS={'https://allowed'},authorized_roots=roots,checked_workspace=common.checked_workspace,list_files=common.list_files,read_file=common.read_file)
            with patch.object(runtime,'public_preparation',side_effect=lambda *_:self.read_preparation()),patch.object(runtime,'assert_owner'):
                runtime.handle(h,operation,urlsplit('/?'+(query or urlencode({'workspace':str(self.folder)}))),port)
            return out[0]
        before=self.path.read_bytes()
        self.assertEqual(call('transm/preview',method='GET')[0],405)
        self.assertEqual(call('transm/preview',origin='https://bad')[0],403)
        self.assertEqual(call('transm/preview',cookie='bad')[0],403)
        self.assertEqual(call('transm/import')[0],422)
        self.assertEqual(call('transm/preview',payload={'workspace':str(self.folder),'mode':'incremental','path':'outside'})[0],422)
        code,p=call('transm/preview');self.assertEqual(code,200);self.assertEqual(self.path.read_bytes(),before)
        code,a=call('transm/import',payload={'workspace':str(self.folder),'mode':'incremental','plan_sha256':p['plan_sha256']})
        self.assertEqual(code,200);self.assertEqual(a['inserted'],len(self.index))
        self.assertEqual(call('transm/load',method='GET')[1]['state'],'ready')
        self.assertEqual(call('transm/load',method='GET',cookie='bad')[0],403)
        loaded=call('transm/load',method='GET')[1];r=loaded['rows'][0]
        payload={'workspace':str(self.folder),'adoption_revision':loaded['adoption_revision'],'changes':[{**{k:r[k] for k in ('source_line','sentence_index','fingerprint')},'field':'adopted_corrected','AI_ID':'gpt'}]}
        before=self.path.read_bytes()
        self.assertEqual(call('transm/adopt',origin='https://bad',payload=payload)[0],403)
        self.assertEqual(call('transm/adopt',cookie='bad',payload=payload)[0],403)
        self.assertEqual(call('transm/adopt',method='GET',payload=payload)[0],405)
        self.assertEqual(self.path.read_bytes(),before)
        code,ack=call('transm/adopt',payload=payload);self.assertEqual(code,200);self.assertEqual(ack['state'],'adopted')
        self.assertEqual(call('transm/adopt',payload=payload)[0],409)
        self.assertEqual(call('transm/load',method='GET')[1]['rows'][0]['adopted_corrected'],1)


if __name__=='__main__':unittest.main()
