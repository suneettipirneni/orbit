import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection
from anki.scheduler_pb2 import CardAnswer
sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from note_type_change import apply, mapping, plans, scope


class NoteTypeConversion(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)
        self.reverse = "Basic (and reversed card)"
        self.note = self.add(self.reverse, ["Mercury", "First planet"])
        self.first, self.second = self.note.card_ids()
        self.col._backend.grade_now(card_ids=[self.second], rating=CardAnswer.EASY)

    def add(self, name, fields):
        note = self.col.new_note(self.col.models.by_name(name))
        note.fields = fields
        note.tags = ["space"]
        self.col.add_note(note, 1)
        return note

    def plan(self, target, mode="cards", ids=None):
        source = scope(self.col, {"mode": mode, "ids": ids or [self.first]})
        info = mapping(self.col, {"ticket": source["ticket"], "targetId": self.col.models.by_name(target)["id"]})
        return source, info

    def snapshot(self):
        return self.col.db.all("select id,nid,ord,did,type,queue,due,ivl,reps from cards order by id")

    def test_carry_reverse_card_through_swapped_fields_and_restore(self):
        source, plan = self.plan("Basic", ids=[self.first, self.first])
        self.assertEqual((source["notes"], source["cards"], source["siblings"]), (1, 2, 1))
        self.assertEqual(plan["cardCounts"], [1, 1])
        original = self.snapshot()
        log = self.col.db.all("select * from revlog order by id")
        choice = {"ticket": plan["ticket"], "cards": [1], "fields": [1, 0]}
        self.assertTrue(apply(self.col, choice).can_undo)
        changed = self.col.get_note(self.note.id)
        self.assertEqual(changed.fields, ["First planet", "Mercury"])
        self.assertEqual(changed.tags, ["space"])
        self.assertEqual(changed.guid, self.note.guid)
        self.assertEqual(changed.card_ids(), [self.second])
        self.assertEqual(self.snapshot()[0][3:], original[1][3:])
        self.assertEqual(self.col.db.all("select * from revlog order by id"), log)
        step = self.col.undo_status().last_step
        self.assertTrue(apply(self.col, choice).can_undo)
        self.assertEqual(self.col.undo_status().last_step, step)
        plans.undo(self.col, plan["ticket"])
        self.assertEqual(self.snapshot(), original)
        self.assertEqual(self.col.get_note(self.note.id).fields, self.note.fields)
        with self.assertRaisesRegex(ValueError, "already applied"):
            apply(self.col, choice)

    def test_generate_reverse_cards_and_clozes(self):
        note = self.add("Basic", ["The {{c1::Earth}} orbits the {{c2::Sun}}.", "Example"])
        cid, = note.card_ids()
        _, plan = self.plan(self.reverse, "notes", [note.id])
        apply(self.col, {"ticket":plan["ticket"], "fields":plan["fieldsMap"], "cards":plan["cardsMap"]})
        self.assertEqual(len(note.card_ids()), 2)
        self.assertIn(cid, note.card_ids())
        plans.undo(self.col, plan["ticket"])
        _, plan = self.plan("Cloze", "notes", [note.id])
        self.assertTrue(plan["cloze"])
        self.assertEqual(plan["cardsMap"], [])
        apply(self.col, {"ticket":plan["ticket"], "fields":plan["fieldsMap"], "cards":[]})
        cloze = self.col.get_note(note.id)
        self.assertEqual(cloze["Text"], note.fields[0])
        self.assertEqual([card.ord for card in cloze.cards()], [0, 1])
        plans.undo(self.col, plan["ticket"])
        self.assertEqual(note.card_ids(), [cid])

    def test_stale_selection_target_and_mixed_types(self):
        _, plan = self.plan("Basic")
        choice = {"ticket":plan["ticket"], "fields":[0, 1], "cards":[0]}
        self.note["Back"] = "Changed elsewhere"
        self.col.update_note(self.note)
        with self.assertRaisesRegex(ValueError, "changed"):
            apply(self.col, choice)
        _, plan = self.plan("Basic")
        target = self.col.models.by_name("Basic")
        target["tmpls"][0]["qfmt"] += "!"
        self.col.models.update_dict(target)
        with self.assertRaisesRegex(ValueError, "changed"):
            apply(self.col, {**choice, "ticket":plan["ticket"]})
        other = self.add("Basic", ["Other", "Content"])
        with self.assertRaises(Exception) as mixed:
            self.plan("Cloze", "notes", [self.note.id, other.id])
        self.assertIn("note type", str(mixed.exception).lower())
        _, plan = self.plan("Basic")
        for bad in ([0, 0], [False, 1], [0], [-2, 0], [2, 1]):
            with self.assertRaises(ValueError):
                apply(self.col, {**choice, "ticket":plan["ticket"], "fields":bad})
        self.assertEqual(self.col.get_note(self.note.id).note_type()["name"], self.reverse)

    def test_cloze_to_standard_reduces_siblings_and_honors_external_undo(self):
        note = self.add("Cloze", ["{{c1::Mercury}} and {{c2::Venus}}", "Inner planets"])
        original = sorted(note.card_ids())
        _, plan = self.plan("Basic", "notes", [note.id])
        choice = {"ticket":plan["ticket"], "fields":[0,1], "cards":[]}
        self.assertTrue(apply(self.col, choice).can_undo)
        self.assertEqual(len(note.card_ids()), 1)
        self.assertIn(note.card_ids()[0], original)
        self.col.undo()
        self.assertEqual(sorted(note.card_ids()), original)
        with self.assertRaisesRegex(ValueError, "restored"):
            apply(self.col, choice)
