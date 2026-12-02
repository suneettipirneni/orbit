import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from card_info import card_info


class CardInformation(unittest.TestCase):
    def test_reverse_card_and_review_units(self):
        with tempfile.TemporaryDirectory() as folder:
            col = Collection(str(Path(folder) / "collection.anki2"))
            try:
                note = col.new_note(col.models.by_name("Basic (and reversed card)"))
                note["Front"], note["Back"] = "Planet", "<b>Earth</b>"
                col.add_note(note, 1)
                cid = note.cards()[1].id
                info = card_info(col, cid)
                self.assertEqual((info["question"], info["answer"]), ("Earth", "Planet"))
                self.assertEqual((info["memory"], info["retrievability"], info["log"]), (None, None, []))
                for timestamp, rating, interval, ms, kind in [(1700000000000, 1, -60, 3500, 0),
                                                              (1700000100000, 3, 4, 1400, 1),
                                                              (1700000200000, 0, 0, 0, 4)]:
                    col.db.execute("insert into revlog values (?, ?, -1, ?, ?, 0, 0, ?, ?)",
                                   timestamp, cid, rating, interval, ms, kind)
                log = card_info(col, cid)["log"]
                self.assertEqual([row["timestamp"] for row in log], [1700000200, 1700000100, 1700000000])
                self.assertEqual([row["intervalSeconds"] for row in log], [0, 345600, 60])
                self.assertEqual(log[0]["kind"], "Manual")
                self.assertAlmostEqual(log[1]["seconds"], 1.4)
            finally:
                col.close()
