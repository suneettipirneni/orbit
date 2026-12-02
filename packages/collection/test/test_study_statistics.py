import sys
import tempfile
import unittest
from pathlib import Path
from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from study_statistics_oracle import study_statistics, statistics_cards, DAY_MS


class StatisticsParity(unittest.TestCase):
    def test_deck_scope_scheduler_day_and_native_graph_values(self):
        with tempfile.TemporaryDirectory() as tmp:
            col = Collection(str(Path(tmp) / "collection.anki2"))
            try:
                parent = col.decks.add_normal_deck_with_name("Study").id
                child = col.decks.add_normal_deck_with_name("Study::Japanese").id
                note = col.new_note(col.models.by_name("Basic"))
                note.fields = ["星", "Star"]
                col.add_note(note, child)
                card = note.cards()[0]
                card.queue = card.type = 2
                card.ivl = 24
                card.due = col.sched.today + 3
                col.update_card(card)
                boundary = col.sched.day_cutoff * 1000 - 7 * DAY_MS
                for start, cid, rating, kind in [(boundary-1, card.id, 2, 1),
                                                  (boundary, card.id, 3, 1),
                                                  (boundary+1, card.id, 2, 1),
                                                  (boundary+2, card.id, 0, 4),
                                                  (boundary+3, card.id+999, 1, 1)]:
                    col.db.execute("insert into revlog values (?, ?, -1, ?, 30, 24, 2500, 1500, ?)",
                                   start, cid, rating, kind)
                all_stats = study_statistics(col, 7)
                scoped = study_statistics(col, 7, parent)
                self.assertEqual(all_stats["history"][0]["answers"], [1, 1, 1, 0])
                self.assertEqual(scoped["history"][0]["milliseconds"], [0, 1500, 1500, 0])
                self.assertEqual(scoped["forecast"][3], 1)
                self.assertEqual(col.find_cards(scoped["scopeQuery"]), [card.id])
                self.assertEqual(scoped["history"][0]["startMs"], boundary)
                end = boundary + DAY_MS
                query = statistics_cards(col, boundary, end, parent, 3)
                self.assertIn("prop:rated=-6:3", query)
                self.assertEqual(col.find_cards(query), [card.id])
                self.assertEqual(col.find_cards(statistics_cards(col, boundary, end, rating=1)), [])
                # One card contributes two answers and appears only once in the drill-down.
                self.assertEqual(col.find_cards(statistics_cards(col, boundary, end, parent)), [card.id])
                manual = col.new_note(col.models.by_name("Basic"))
                manual.fields = ["Manual change", "no graded review"]
                col.add_note(manual, child)
                col.db.execute("insert into revlog values (?, ?, -1, 3, 10, 5, 0, 0, 4)",
                               boundary + 4, manual.cards()[0].id)
                self.assertEqual(statistics_cards(col, boundary, end, parent, 3), f"cid:{card.id}")
                self.assertEqual(col.find_cards(statistics_cards(col, boundary-1, boundary)), [card.id])
                native = col._backend.graphs(search="deck:Study", days=7)
                native_retention = native.true_retention.week
                self.assertEqual(scoped["retention"]["mature"], [native_retention.mature_passed, native_retention.mature_failed])
                self.assertEqual(scoped["forecast"][:7], [native.future_due.future_due.get(i, 0) for i in range(7)])
                self.assertEqual(len(study_statistics(col, 365)["history"]), 365)
                with self.assertRaises(ValueError):
                    study_statistics(col, 30, 99)
            finally:
                col.close()
