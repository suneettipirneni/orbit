import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection
sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from batch_tags import change_tags, set_marked, tickets
from card_browser import preview_card_ids
from browser_oracle import browse_cards
from note_browser import browse_notes
from saved_searches import change_saved_search, saved_searches


class BatchTags(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)
        model = self.col.models.by_name("Basic (and reversed card)")
        self.notes = []
        for title, tags in (("A", ["plant", "plant::fern"]), ("B", ["plant::fern"]), ("C", ["plant"])):
            note = self.col.new_note(model)
            note.fields = [title, "answer"]
            note.tags = tags
            self.col.add_note(note, 1)
            self.notes.append(note)
        a, b, _ = self.notes
        self.ids = [*a.card_ids(), b.card_ids()[0]]

    def change(self, mode, tags, ids=None):
        return change_tags(self.col, {"mode": mode, "tags": tags,
                                      "cardIds": self.ids if ids is None else ids}).count

    def test_note_scope_add_remove_retry_and_undo(self):
        self.assertEqual(self.change("add", "  Fieldwork::Spring\tsurvey "), 2)
        self.assertEqual(self.change("add", "fieldwork::spring"), 0)
        self.assertEqual(len(self.col.find_cards("tag:survey")), 4)
        self.assertEqual(self.change("remove", "PLANT"), 2)
        self.assertEqual(self.change("remove", "plant"), 0)
        self.assertEqual(self.col.get_note(self.notes[2].id).tags, ["plant"])
        self.col.undo()
        self.assertIn("plant::fern", self.col.get_note(self.notes[1].id).tags)

    def test_stale_or_invalid_selection_is_atomic(self):
        self.col.remove_notes([self.notes[1].id])
        with self.assertRaisesRegex(ValueError, "no longer exist"):
            self.change("add", "unapplied")
        self.assertEqual(len(self.col.find_notes("tag:unapplied")), 0)
        with self.assertRaisesRegex(ValueError, "at least one"):
            self.change("remove", "  ", self.notes[0].card_ids())

    def test_marks_use_exact_note_tag_across_siblings_search_and_undo(self):
        col = self.col
        a, b, other = self.notes
        change_tags(col, {"noteIds": [a.id], "mode": "add", "tags": "Marked"})
        change_tags(col, {"noteIds": [a.id, other.id], "mode": "add", "tags": "Marked::fieldwork"})
        # Anki initializes card statistics on first inspection.
        browse_cards(col, "", "all", 0)
        cards_before = col.db.all("select * from cards order by id")
        mark = {"cardIds": self.ids, "marked": True}
        self.assertEqual(set_marked(col, mark).count, 1)
        self.assertIsNone(set_marked(col, mark).ticket)
        self.assertEqual(browse_notes(col, "", "marked", 0)["total"], 2)
        self.assertEqual(browse_cards(col, "is:new", "marked", 0)["total"], 4)
        self.assertCountEqual(preview_card_ids(col, "", "marked"), [*a.card_ids(), *b.card_ids()])
        change_saved_search(col, dict(action="save", name="Marked cards", scope="marked", query="is:new"))
        self.assertEqual(len(col.find_cards(saved_searches(col)[0]["query"])), 4)
        cleared = set_marked(col, {"noteIds": [a.id, b.id, other.id], "marked": False})
        self.assertEqual(cleared.count, 2)
        self.assertFalse(col.get_note(a.id).has_tag("marked"))
        self.assertTrue(col.get_note(a.id).has_tag("marked::fieldwork"))
        self.assertEqual(browse_cards(col, "", "marked", 0)["total"], 0)
        tickets.undo(col, cleared.ticket)
        self.assertEqual(browse_cards(col, "", "marked", 0)["total"], 4)
        with self.assertRaisesRegex(ValueError, "no longer exist"):
            set_marked(col, {"cardIds": [a.card_ids()[0], 7], "marked": False})
        self.assertTrue(col.get_note(a.id).has_tag("marked"))
        self.assertEqual(col.db.all("select * from cards order by id"), cards_before)

    def test_direct_note_selection_and_scoped_undo(self):
        a, b, other = self.notes
        ids = [a.id, a.id, b.id]
        change = {"noteIds": ids, "mode": "remove", "tags": "plant"}
        result = change_tags(self.col, change)
        self.assertEqual(result.count, 2)
        self.assertEqual(self.col.get_note(other.id).tags, ["plant"])
        tickets.undo(self.col, result.ticket)
        self.assertEqual(set(self.col.get_note(a.id).tags), {"plant", "plant::fern"})
        result = change_tags(self.col, change)
        self.assertIsNone(change_tags(self.col, change).ticket)
        change_tags(self.col, {"noteIds": [other.id], "mode": "add", "tags": "later"})
        with self.assertRaisesRegex(ValueError, "newer undo step"):
            tickets.undo(self.col, result.ticket)
        self.col.remove_notes([b.id])
        with self.assertRaisesRegex(ValueError, "no longer exist"):
            change_tags(self.col, {**change, "mode": "add", "tags": "partial"})
        self.assertEqual(list(self.col.find_notes("tag:partial")), [])

    def test_selected_cards_on_separate_pages_mark_only_their_notes(self):
        for index in range(48):
            note = self.col.new_note(self.col.models.by_name("Basic"))
            note.fields = [f"Question {index}", "Answer"]
            self.col.add_note(note, 1)
        first = browse_cards(self.col, "", "all", 0)["rows"][0]
        last = browse_cards(self.col, "", "all", 1)["rows"][-1]
        self.assertNotEqual(first["noteId"], last["noteId"])
        result = set_marked(self.col, {"cardIds": [first["id"], last["id"]], "marked": True})
        self.assertEqual(result.count, 2)
        notes = browse_notes(self.col, "", "marked", 0)["rows"]
        self.assertCountEqual([note["id"] for note in notes], [first["noteId"], last["noteId"]])
        tickets.undo(self.col, result.ticket)
        self.assertEqual(browse_notes(self.col, "", "marked", 0)["total"], 0)
