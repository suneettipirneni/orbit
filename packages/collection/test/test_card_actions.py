import tempfile
import unittest
import sys
from pathlib import Path

from anki.collection import Collection
sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from card_actions import change_cards
from browser_oracle import browse_cards
from collection_api import library


class CardActions(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)
        model = self.col.models.by_name("Basic (and reversed card)")
        for front in ("Spring", "Fall"):
            note = self.col.new_note(model)
            note.fields = [front, "Season"]
            self.col.add_note(note, 1)
        self.a, self.b, self.c, self.d = self.col.find_cards("", order="c.id asc")

    def change(self, action, ids, **extra):
        return change_cards(self.col, {"cardIds": ids, "action": action, **extra}).count

    def test_mixed_queues_and_idempotent_restore(self):
        self.change("suspend", [self.a])
        self.col.sched.bury_cards([self.b], manual=False)
        self.assertEqual(self.change("bury", [self.a, self.b, self.c]), 1)
        self.assertEqual(self.change("bury", [self.a, self.b, self.c]), 0)
        self.assertEqual(browse_cards(self.col, "", "buried", 0)["total"], 2)
        self.assertEqual(self.change("unsuspend", [self.a, self.b, self.c]), 1)
        self.assertEqual(self.change("unsuspend", [self.a, self.b, self.c]), 0)
        self.assertEqual(self.col.get_card(self.b).queue, -2)
        self.assertEqual(self.col.get_card(self.c).queue, -3)
        self.change("suspend", [self.a])
        self.assertEqual(self.change("unbury", [self.a, self.b, self.c]), 2)
        self.assertEqual(self.col.get_card(self.a).queue, -1)
        self.assertEqual(self.change("unbury", [self.a]), 0)
        self.assertEqual(self.col.get_card(self.d).queue, 0)

    def test_flag_labels_undo_and_stale_selection(self):
        self.col.set_config("flagLabels", {"4": "Revisit"})
        self.assertEqual(library(self.col,"Local")["flagLabels"]["4"], "Revisit")
        for value in range(1,8):
            self.assertEqual(self.change("flag", [self.a,self.a], flag=value), 1)
            self.assertEqual(self.change("flag", [self.a], flag=value), 0)
            row = browse_cards(self.col, f"flag:{value}", "all", 0)["rows"][0]
            self.assertEqual((row["id"],row["flag"]), (self.a,value))
        self.change("flag", [self.a], flag=0)
        self.col.undo()
        self.assertEqual(self.col.get_card(self.a).user_flag(), 7)
        for action in ("suspend","bury","flag"):
            with self.assertRaisesRegex(ValueError,"no longer exist"):
                self.change(action, [self.a,self.d+9999], flag=1)
        self.assertEqual(self.col.get_card(self.a).queue, 0)
        self.assertEqual(self.col.get_card(self.a).user_flag(), 7)
        self.assertEqual(self.col.get_card(self.b).user_flag(), 0)
