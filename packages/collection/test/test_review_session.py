import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "apps/desktop/test"))
from review_session import ReviewSession


class ReviewSessionBrowsing(unittest.TestCase):
    def test_query_resolves_live_session_answers(self):
        with tempfile.TemporaryDirectory() as folder:
            col = Collection(str(Path(folder) / "collection.anki2"))
            try:
                cards = []
                for planet in ("Earth", "Jupiter", "Mars"):
                    note = col.new_note(col.models.by_name("Basic"))
                    note["Front"], note["Back"] = planet, "Planet"
                    col.add_note(note, 1)
                    cards.append(note.cards()[0].id)
                earth, jupiter, mars = cards
                session = ReviewSession(1)
                for step, (cid, ease) in enumerate([(mars, 1), (earth, 1), (earth, 4), (jupiter, 1)]):
                    log_id = 1700000000000 + step
                    col.db.execute("insert into revlog values (?, ?, -1, ?, 1, 0, 0, 500, 1)",
                                   log_id, cid, ease)
                    if step:
                        session.steps[log_id] = step
                self.assertEqual(session.summary(col)["ratings"], [2, 0, 0, 1])
                self.assertEqual(set(col.find_cards(session.card_query(col, None))), {earth, jupiter})
                self.assertEqual(set(col.find_cards(session.card_query(col, 1))), {earth, jupiter})
                self.assertEqual(list(col.find_cards(session.card_query(col, 4))), [earth])
                col.db.execute("delete from revlog where id=?", log_id)
                self.assertEqual(list(col.find_cards(session.card_query(col, 1))), [earth])
                with self.assertRaises(ValueError):
                    session.card_query(col, 3)
            finally:
                col.close()
