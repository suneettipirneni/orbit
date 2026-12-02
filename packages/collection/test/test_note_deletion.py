import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection
from anki.scheduler.v3 import CardAnswer

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from note_deletion import preview, remove, tickets


class NoteDeletion(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        self.col = Collection(str(self.directory / "collection.anki2"))
        self.addCleanup(self.col.close)
        self.notes = []
        for name in ("Light-year", "Parsec", "Astronomical unit"):
            note = self.col.new_note(self.col.models.by_name("Basic (and reversed card)"))
            note.fields = [name, "Unit of distance"]
            note.tags = ["astronomy::distance"]
            self.col.add_note(note, 1)
            self.notes.append(note)
        self.a, self.b = self.notes[0].card_ids()
        self.col._backend.grade_now(card_ids=[self.b], rating=CardAnswer.EASY)

    def test_related_cards_and_exact_undo(self):
        original = self.col.db.all("select id,nid,due,queue,ivl,reps from cards order by id")
        history = self.col.db.all("select * from revlog order by id")
        result = preview(self.col,"cards",[self.a,self.a])
        self.assertEqual((result["notes"],result["cards"],result["siblings"]),(1,2,1))
        self.assertEqual(result["sample"][0]["title"],"Light-year")
        self.assertTrue(remove(self.col,result["ticket"]).can_undo)
        self.assertTrue(remove(self.col,result["ticket"]).can_undo)
        self.assertEqual(self.col.find_notes(""), [n.id for n in self.notes[1:]])
        tickets.undo(self.col,result["ticket"])
        tickets.undo(self.col,result["ticket"])
        self.assertEqual(self.col.db.all("select id,nid,due,queue,ivl,reps from cards order by id"),original)
        self.assertEqual(self.col.db.all("select * from revlog order by id"),history)
        self.assertEqual(self.col.get_note(self.notes[0].id).fields,self.notes[0].fields)
        with self.assertRaisesRegex(ValueError,"undone"):
            remove(self.col,result["ticket"])

    def test_multiple_notes_and_newer_undo(self):
        ids = [n.id for n in self.notes]
        selected = preview(self.col,"notes",ids+[ids[0]])
        self.assertEqual((selected["notes"],selected["cards"],selected["siblings"]),(3,6,0))
        self.assertEqual(preview(self.col,"cards",[self.a,self.b])["siblings"],0)
        remove(self.col,selected["ticket"])
        self.col.decks.add_normal_deck_with_name("Fresh")
        self.assertFalse(remove(self.col,selected["ticket"]).can_undo)
        with self.assertRaisesRegex(ValueError,"newer undo"):
            tickets.undo(self.col,selected["ticket"])
        self.assertTrue(self.col.decks.by_name("Fresh"))
        self.assertEqual(self.col.find_notes(""),[])

    def test_stale_fields_and_siblings(self):
        selected = preview(self.col,"cards",[self.a])
        self.notes[0]["Back"] = "Edited after preview"
        self.col.update_note(self.notes[0])
        with self.assertRaisesRegex(ValueError,"changed"):
            remove(self.col,selected["ticket"])
        selected = preview(self.col,"notes",[self.notes[0].id])
        self.col._backend.grade_now(card_ids=[self.b],rating=CardAnswer.GOOD)
        with self.assertRaisesRegex(ValueError,"changed"):
            remove(self.col,selected["ticket"])
        self.assertEqual(len(self.col.find_cards("")),6)

    def test_missing_ids_and_profile_isolation(self):
        for mode, ids in (("notes",[]),("notes",[self.notes[0].id,99]),("cards",[self.a,99])):
            with self.assertRaises(ValueError):
                preview(self.col,mode,ids)
        selected = preview(self.col,"notes",[self.notes[0].id])
        other = Collection(str(self.directory / "another.anki2"))
        try:
            with self.assertRaisesRegex(ValueError,"current collection"):
                remove(other,selected["ticket"])
        finally:
            other.close()
        self.col.remove_notes([self.notes[0].id])
        with self.assertRaisesRegex(ValueError,"no longer exist"):
            remove(self.col,selected["ticket"])

    def test_sort_field_fidelity_and_zero_card_notes(self):
        note = self.notes[0]
        note["Front"] = "<b>0007</b>"
        self.col.update_note(note)
        selected = preview(self.col, "notes", [note.id])
        self.assertEqual(selected["sample"][0]["title"], "0007")
        self.col.db.execute("delete from cards where nid=?", note.id)
        selected = preview(self.col, "notes", [note.id])
        self.assertEqual((selected["cards"], selected["notes"]), (0, 1))
        remove(self.col, selected["ticket"])
        tickets.undo(self.col, selected["ticket"])
        self.assertEqual(self.col.get_note(note.id)["Front"], "<b>0007</b>")
