"""WP07A2: exercise the same card update used inside the publisher."""
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from translation_frame_publish import base

class PortalCardTests(unittest.TestCase):
    def setUp(self):
        self.prefix='<section>\n      <article id="lab-frame"><h2>Frame</h2></article>\n'
        self.other='      <article id="lab-sentence"><h2>Sentence</h2></article>\n'
        self.old='      <article id="lab-translation"><h2>校译工作台</h2></article>\n'
        self.suffix='    </section>\n<footer>unchanged</footer>\n'
        self.expected=self.prefix+base.CARD+self.other+self.suffix

    def test_existing_card_replaced_only_once(self):
        html=self.prefix+self.old+self.other+self.suffix
        updated=base.update_home_card(html,base.NAME,base.CARD)
        self.assertEqual(updated,self.expected)
        self.assertIn('待译工作台',updated)
        self.assertEqual(base.update_home_card(updated,base.NAME,base.CARD),updated)

    def test_first_add_even_when_frame_already_present(self):
        html=self.prefix+self.other+self.suffix
        updated=base.update_home_card(html,base.NAME,base.CARD)
        self.assertEqual(updated,self.prefix+self.other+base.CARD+self.suffix)
        self.assertEqual(base.update_home_card(updated,base.NAME,base.CARD),updated)

    def test_ambiguous_or_wrong_identity_rejected(self):
        for html,card in [(self.prefix+self.old+self.old+self.suffix,base.CARD),
                          (self.prefix+'<div id="lab-translation"></div>'+self.suffix,base.CARD),
                          (self.prefix+self.suffix,'<article id="other"></article>'),
                          (self.prefix,base.CARD)]:
            with self.subTest(html=html,card=card):
                with self.assertRaises(RuntimeError):
                    base.update_home_card(html,base.NAME,card)

if __name__=='__main__':unittest.main()
