"""The retired preparation API cannot reach any user data."""
import io,json,types,unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from test_translation_preparation import runtime

class TransmRetiredTests(unittest.TestCase):
    def test_all_old_routes_retired_without_reading_body_or_database(self):
        def call(op,method):
            out=[]
            h=types.SimpleNamespace(command=method,headers={},rfile=io.BytesIO(b'invalid'),respond=lambda code,body,*_:out.append((code,json.loads(body))))
            with patch.object(runtime,'identity',side_effect=AssertionError('no data access')),patch.object(runtime,'read_saved',side_effect=AssertionError('no table read')),patch.object(runtime,'initialize',side_effect=AssertionError('no write')):
                runtime.handle(h,op,urlsplit('/?workspace=/never'),object())
            self.assertEqual(h.rfile.tell(),0)
            return out[0]
        self.assertEqual(call('transm/ownership','GET'),(410,{'owner':'lab-transm','state':'retired'}))
        for op in ['load','preview','import','ownership']:
            for method in ['GET','POST','PUT','HEAD']:
                self.assertEqual(call('transm/'+op,method)[0],410)

if __name__=='__main__':unittest.main()
