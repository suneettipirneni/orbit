import sys
import tempfile
import unittest
from pathlib import Path
from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from deck_deletion import preview, remove, tickets
from filtered_decks import options, build


class DeckDeletion(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)
        self.child = self.col.decks.add_normal_deck_with_name("Study::Planets").id
        self.parent = self.col.decks.id_for_name("Study")
        self.home = self.col.decks.add_normal_deck_with_name("Other").id

    def note(self, deck, word, model="Basic"):
        note = self.col.new_note(self.col.models.by_name(model))
        note.fields = [word, "Answer"]
        self.col.add_note(note, deck)
        return note

    def filtered(self, name, cards):
        draft = options(self.col, 0)["draft"]
        query = "cid:" + ",".join(str(c.id) for c in cards)
        return build(self.col, draft | {"name": name, "terms": [dict(search=query, limit=20, order=1)]}).id

    def test_mixed_branch_and_exact_undo(self):
        col = self.col
        note = self.note(self.child, "Keep sibling", "Basic (and reversed card)")
        first, sibling = note.cards()
        col.set_deck([sibling.id], self.home)
        borrowed = self.note(self.home, "Borrowed").cards()[0]
        lent = self.note(self.parent, "Lent outside").cards()[0]
        filtered = self.filtered("Study::Practice", [borrowed])
        self.filtered("Practice elsewhere", [lent])
        col.db.execute("insert into revlog values (?, ?, -1, 3, 8, 5, 2500, 1200, 1)", 1700000000000, first.id)
        before = col.db.all("select id, nid, did, odid, due, odue from cards order by id")
        scope = preview(col, self.parent)
        self.assertEqual((scope["deletedCards"], scope["deletedNotes"], scope["returnedCards"]), (2, 1, 1))
        self.assertEqual(scope["lentCards"], 1)
        self.assertCountEqual(scope["subdecks"], ["Study::Practice", "Study::Planets"])
        result = remove(col, scope["ticket"])
        self.assertTrue(result.can_undo)
        step = col.undo_status()
        remove(col, scope["ticket"])
        self.assertEqual(step, col.undo_status())
        self.assertIsNone(col.decks.get(filtered, default=False))
        self.assertEqual(set(col.find_cards("")), {borrowed.id, sibling.id})
        self.assertEqual(col.get_card(borrowed.id).did, self.home)
        self.assertEqual(col.get_note(note.id).cards()[0].id, sibling.id)
        tickets.undo(col, scope["ticket"])
        self.assertEqual(before, col.db.all("select id, nid, did, odid, due, odue from cards order by id"))
        self.assertEqual(col.db.scalar("select count(*) from revlog where cid=?", first.id), 1)
        with self.assertRaisesRegex(ValueError, "undone"):
            remove(col, scope["ticket"])

    def test_filtered_default_and_stale_selection(self):
        col = self.col
        card = self.note(1, "Card").cards()[0]
        filtered = self.filtered("Practice", [card])
        scope = preview(col, filtered)
        self.assertEqual((scope["deletedCards"], scope["deletedNotes"], scope["returnedCards"]), (0, 0, 1))
        remove(col, scope["ticket"])
        self.assertEqual(col.get_card(card.id).did, 1)
        col.decks.add_normal_deck_with_name("Default::Topics")
        default = preview(col, 1)
        self.assertTrue(default["resetsDefault"])
        remove(col, default["ticket"])
        self.assertEqual(col.decks.name(1), "Default")
        self.assertIsNone(col.decks.id_for_name("Default::Topics"))
        self.assertFalse(col.find_cards(""))
        col.undo()
        with self.assertRaisesRegex(ValueError, "restored"):
            remove(col, default["ticket"])
        self.assertEqual(col.get_card(card.id).did, 1)
        first = self.note(self.child, "A").cards()[0]
        other = self.note(self.home, "B").cards()[0]
        prior = preview(col, self.parent)
        col.set_deck([first.id], self.home)
        col.set_deck([other.id], self.child)
        with self.assertRaisesRegex(ValueError, "changed"):
            remove(col, prior["ticket"])
        with self.assertRaisesRegex(ValueError, "newer undo step"):
            tickets.undo(col, default["ticket"])

    def test_retry_after_native_undo_preserves_restored_deck(self):
        col = self.col
        card = self.note(self.child, "Restored").cards()[0]
        ticket = preview(col, self.parent)["ticket"]
        remove(col, ticket)
        col.undo()
        with self.assertRaisesRegex(ValueError, "restored"):
            remove(col, ticket)
        self.assertEqual(col.get_card(card.id).did, self.child)
