from copy import deepcopy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

from anki.collection import Collection
from anki.cards import Card
from anki.scheduler.v3 import CardAnswer

root = Path(__file__).resolve().parents[2]
sys.path.extend([str(root / "collection/test/oracle"), str(root / "anki-renderer/test/oracle")])
from editor_oracle import layout
from template_layout import preview_layout, save_layout


class TemplateStructureTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.col = Collection(str(Path(self.folder.name) / "collection.anki2"))
        self.model = self.col.models.by_name("Basic (and reversed card)")
        self.mid = self.model["id"]
        self.note = self.col.new_note(self.model)
        self.note.fields = ["Gas giant with rings", "Saturn"]
        self.col.add_note(self.note, 1)

    def tearDown(self):
        self.col.close()
        self.folder.cleanup()

    def draft(self):
        return {**layout(self.col, self.mid), "modelId": self.mid}

    def test_reorder_rename_and_new_type_preserve_card_and_history(self):
        col = self.col
        queued = col.sched.get_queued_cards().cards[0]
        card = Card(col, backend_card=queued.card)
        card.start_timer()
        col.sched.answer_card(col.sched.build_answer(card=card, states=queued.states, rating=CardAnswer.GOOD))
        def history():
            return col.db.all("select * from revlog where cid=?", card.id)
        def schedule():
            current = col.get_card(card.id)
            return current.did, current.queue, current.type, current.due, current.ivl, current.reps
        scheduled = schedule()
        reviews = history()
        self.assertTrue(reviews)
        ids = {c.ord: c.id for c in self.note.cards()}
        before = self.draft()
        reverse, forward = before["templates"][::-1]
        reverse = {**reverse, "name": "Recall question"}
        extra = {"name": "Context", "front": "Explain {{Front}}", "back": "{{Back}}"}
        draft = {**before, "templateOrder": [1, None, 0], "templates": [reverse, extra, forward]}
        face = preview_layout(col, {**draft,"index":1,"ordinal":0,"side":"question","values":self.note.fields,
                                    "tags":"","noteId":self.note.id})
        self.assertIn("Explain Gas giant", face["html"])
        self.assertEqual(len(self.note.cards()), 2)
        save_layout(col, draft)
        cards = {c.ord:c for c in self.note.cards()}
        self.assertEqual((cards[0].id,cards[2].id),(ids[1],ids[0]))
        self.assertNotIn(cards[1].id, ids.values())
        self.assertEqual(history(), reviews)
        self.assertEqual(schedule(), scheduled)
        self.assertEqual(self.draft()["cardCounts"], [1,1,1])
        with self.assertRaisesRegex(ValueError, "changed"):
            save_layout(col, draft)
        col.undo()
        self.assertEqual(self.draft()["templates"], before["templates"])
        self.assertEqual({c.ord:c.id for c in self.note.cards()},ids)
        self.assertEqual(history(), reviews)
        self.assertEqual(schedule(), scheduled)

    def test_removal_requires_current_card_count_and_undo_restores_card(self):
        col = self.col
        before = self.draft()
        card = self.note.cards()[1]
        draft = {**before, "templateOrder":[0], "templates":before["templates"][:1]}
        for count in (None, [0]):
            with self.assertRaisesRegex(ValueError, "affected cards"):
                save_layout(col, {**draft,"confirmedRemovalCounts":count})
        second = col.new_note(self.model)
        second.fields = ["Second", "Note"]
        col.add_note(second, 1)
        with self.assertRaisesRegex(ValueError, "affected cards"):
            save_layout(col, {**draft, "confirmedRemovalCounts":[1]})
        save_layout(col, {**draft,"confirmedRemovalCounts":[2]})
        self.assertNotIn(card.id, self.note.card_ids())
        col.undo()
        self.assertIn(card.id, self.note.card_ids())

    def test_invalid_mapping_and_cloze_restriction(self):
        base=self.draft()
        for order in ([0,0],[1,2],[-1,0],[]):
            with self.assertRaises(ValueError):
                save_layout(self.col,{**base,"templateOrder":order})
        cloze=self.col.models.by_name("Cloze")["id"]
        with self.assertRaisesRegex(ValueError,"Cloze"):
            save_layout(self.col,{**layout(self.col,cloze),"modelId":cloze,"templateOrder":[0]})
        same=deepcopy(base["templates"])
        same[1]["name"]=same[0]["name"]
        with self.assertRaisesRegex(ValueError,"unique"):
            save_layout(self.col,{**base,"templates":same,"templateOrder":[0,1]})
