import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from browser_oracle import browse_cards
from note_browser import browse_notes
from inspector_oracle import note_details
from editor_oracle import editable_note
from note_editor import save_note


class NoteBrowser(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)

    def add(self, model, fields):
        note = self.col.new_note(self.col.models.by_name(model))
        note.fields = fields
        note.tags = ["astronomy"]
        self.col.add_note(note, 1)
        return note

    def test_scoped_sibling_search_and_shared_edit(self):
        reverse = self.add("Basic (and reversed card)", ["星", "Star"])
        cloze = self.add("Cloze", ["{{c1::Earth}} orbits {{c2::the Sun}}", ""])
        deck_id = self.col.decks.add_normal_deck_with_name("Japanese").id
        back = reverse.cards()[1]
        self.col.set_deck([back.id], deck_id)
        self.col.sched.suspend_cards([back.id])
        matches = browse_notes(self.col, "deck:Japanese tag:astronomy", "suspended", 0)
        self.assertEqual(matches["total"], 1)
        self.assertEqual(matches["rows"][0]["id"], reverse.id)
        self.assertEqual(matches["rows"][0]["cardCount"], 2)
        self.assertEqual(browse_notes(self.col, "deck:Default", "suspended", 0)["total"], 0)
        details = note_details(self.col, reverse.id)
        self.assertEqual([c["deck"] for c in details["cards"]], ["Default", "Japanese"])
        self.assertEqual([c["state"] for c in details["cards"]], ["New", "Suspended"])
        self.assertEqual([c["template"] for c in note_details(self.col, cloze.id)["cards"]], ["Cloze 1", "Cloze 2"])
        editor = editable_note(self.col, note_id=reverse.id)
        save_note(self.col, reverse.id, editor["revision"], ["星", "A star"], "night-sky")
        self.assertEqual(self.col.get_card(back.id).note()["Back"], "A star")
        self.assertEqual(browse_notes(self.col, 'tag:night-sky', 'all', 0)["total"], 1)

    def test_pagination_counts_notes_before_slicing(self):
        notes = [self.add("Basic (and reversed card)", [str(i), "Reverse"]) for i in range(51)]
        first = browse_notes(self.col, "", "new", 0)
        last = browse_notes(self.col, "", "new", 20)
        self.assertEqual((first["total"], len(first["rows"]), last["page"], len(last["rows"])), (51, 50, 1, 1))
        self.assertEqual({r["id"] for r in first["rows"] + last["rows"]}, {n.id for n in notes})

    def test_due_column_sorts_before_paging(self):
        for i in range(51):
            self.add("Basic", [str(i), "Back"])
        first = browse_cards(self.col, "", "new", 0, "asc")
        last = browse_cards(self.col, "", "new", 1, "asc")
        descending = browse_cards(self.col, "", "new", 0, "desc")
        positions = [r["duePosition"] for r in first["rows"] + last["rows"]]
        self.assertEqual(len(set(positions)), 51)
        self.assertEqual(positions, sorted(positions))
        self.assertEqual([r["duePosition"] for r in descending["rows"]], positions[::-1][:50])

    def test_grid_columns_sort_entire_collection(self):
        for i in range(51):
            card = self.add("Basic", [str(i), "Back"]).cards()[0]
            card.reps = 50 - i
            self.col.update_card(card)
        for direction in ("asc", "desc"):
            sort = {"column": "reviews", "direction": direction}
            rows = [r for p in (0, 1) for r in browse_cards(self.col, "", "all", p, sort=sort)["rows"]]
            self.assertEqual([r["reviews"] for r in rows], sorted(range(51), reverse=direction == "desc"))
