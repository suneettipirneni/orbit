import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from card_moves import move_cards


class CardMoves(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)
        note = self.col.new_note(self.col.models.by_name("Basic (and reversed card)"))
        note.fields = ["A", "B"]
        self.col.add_note(note, 1)
        self.front, self.back = note.cards()
        self.deck = self.col.decks.add_normal_deck_with_name("Japanese::Vocabulary").id

    def test_one_sibling_move_undo_and_idempotent_retry(self):
        self.assertEqual(move_cards(self.col, [self.front.id, self.front.id], self.deck).count, 1)
        self.assertEqual(self.col.get_card(self.back.id).did, 1)
        self.assertEqual(self.col.get_card(self.front.id).due, self.front.due)
        self.col.undo()
        self.assertEqual(self.col.get_card(self.front.id).did, 1)
        move_cards(self.col, [self.front.id], self.deck)
        self.assertEqual(move_cards(self.col, [self.front.id], self.deck).count, 0)

    def test_stale_card_and_invalid_destination_do_not_partially_move(self):
        with self.assertRaisesRegex(ValueError, "no longer exist"):
            move_cards(self.col, [self.front.id, self.back.id + 999], self.deck)
        self.assertEqual(self.col.get_card(self.front.id).did, 1)
        filtered = self.col.decks.new_filtered("Cram")
        for did in (filtered, self.deck + 999):
            with self.assertRaisesRegex(ValueError, "regular deck"):
                move_cards(self.col, [self.front.id], did)
