import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection
from anki.cards import Card
from anki.scheduler_pb2 import CardAnswer

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from card_browser import preview_card_ids
from browser_oracle import browse_cards
from inspector_oracle import card_fields
from collection_api import create_deck, library


class CollectionRoundTrip(unittest.TestCase):
    def test_card_browser_search_and_pages(self):
        with tempfile.TemporaryDirectory() as folder:
            col = Collection(str(Path(folder) / "collection.anki2"))
            try:
                did = create_deck(col, "Planets").id
                for i in range(53):
                    note = col.new_note(col.models.by_name("Basic"))
                    note["Front"], note["Back"] = f"Question {i}", "<b>Answer</b>"
                    note.tags = ["astronomy"]
                    col.add_note(note, did)
                first = browse_cards(col, "deck:Planets tag:astronomy", "all", 0)
                last = browse_cards(col, "deck:Planets tag:astronomy", "all", 99)
                self.assertEqual((first["total"], len(first["rows"]), last["page"], len(last["rows"])), (53, 50, 1, 3))
                self.assertEqual(len({r["id"] for r in first["rows"] + last["rows"]}), 53)
                query = "deck:Planets tag:astronomy"
                for direction in ("asc", "desc"):
                    sort = {"column": "due", "direction": direction}
                    ids = preview_card_ids(col, query, "new", sort)
                    pages = [browse_cards(col, query, "new", n, sort=sort) for n in (0, 1)]
                    self.assertEqual(ids, [row["id"] for page in pages for row in page["rows"]])
                    self.assertEqual(preview_card_ids(col, query, "new", sort, [ids[50], ids[49]]), ids[49:51])
                self.assertEqual(col.db.scalar("select count(*) from revlog"), 0)
                entry = first["rows"][0]
                self.assertIn("Question", entry["question"])
                fields = card_fields(col, entry["id"])
                self.assertEqual(fields["fields"][1], {"name": "Back", "value": "Answer"})
                self.assertEqual(fields["tags"], ["astronomy"])
                self.assertEqual(browse_cards(col, "tag:absent OR tag:astronomy", "new", 0)["total"], 53)
                self.assertEqual(browse_cards(col, "", "suspended", 0)["total"], 0)
                with self.assertRaises(Exception):
                    browse_cards(col, "(", "all", 0)
            finally:
                col.close()

    def test_nested_totals_real_review_and_reopen(self):
        with tempfile.TemporaryDirectory() as folder:
            path = str(Path(folder) / "collection.anki2")
            col = Collection(path)
            try:
                child = create_deck(col, "Astronomy::Solar system").id
                note = col.new_note(col.models.by_name("Basic"))
                note["Front"], note["Back"] = "Which planet has the Great Red Spot?", "Jupiter"
                col.add_note(note, child)
                col.decks.select(child)
                rows = library(col, "Local")["decks"]
                self.assertEqual([(d["name"], d["new"], d["total"]) for d in rows
                                  if d["name"] != "Default"],
                                 [("Astronomy", 1, 1), ("Solar system", 1, 1)])
                queued = col.sched.get_queued_cards().cards[0]
                card = Card(col, backend_card=queued.card)
                card.start_timer()
                answer = col.sched.build_answer(card=card, states=queued.states, rating=CardAnswer.EASY)
                col.sched.answer_card(answer)
            finally:
                col.close()

            col = Collection(path)
            try:
                self.assertEqual(col.get_note(note.id)["Back"], "Jupiter")
                self.assertEqual(col.get_card(card.id).reps, 1)
                self.assertGreater(col.get_card(card.id).ivl, 0)
                self.assertEqual(library(col, "Local")["reviewed"], 1)
                self.assertEqual(len(col.sched.get_queued_cards().cards), 0)
            finally:
                col.close()


if __name__ == "__main__":
    unittest.main()
