from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch, PropertyMock

from anki.collection import Collection
sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from deck_limits import options, save


class DeckLimitsTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.col = Collection(str(Path(directory.name) / "collection.anki2"))
        self.addCleanup(self.col.close)
        self.did = self.col.decks.id("Course")
        for i in range(7):
            note = self.col.new_note(self.col.models.by_name("Basic"))
            note.fields = [str(i), "answer"]
            self.col.add_note(note, self.did)

    def apply(self, source, **values):
        save(self.col, {"ticket": source["ticket"], "overrides": {**source["overrides"], **values}})

    def get(self):
        return options(self.col, self.did)

    def available(self):
        return next(d.new_count for d in self.col.sched.deck_due_tree().children if d.deck_id == self.did)

    def test_schedule_inheritance_and_one_step_undo(self):
        col = self.col
        peer = col.decks.id("Other course")
        initial = self.get()
        before = col.db.all("select * from cards order by id")
        self.apply(initial, deckNew=3, todayNew=0, deckReview=40, todayReview=18)
        self.assertEqual(self.available(), 0)
        step = col.undo_status().last_step
        self.apply(initial, deckNew=3, todayNew=0, deckReview=40, todayReview=18)
        self.assertEqual(col.undo_status().last_step, step)
        sibling = options(col, peer)
        self.assertEqual(sibling["overrides"], initial["overrides"])
        self.assertEqual(sibling["presetNew"], initial["presetNew"])
        col.undo()
        self.assertEqual(self.get()["overrides"], initial["overrides"])
        self.assertEqual(self.available(), 7)
        with self.assertRaises(ValueError):
            self.apply(initial, deckNew=3, todayNew=0, deckReview=40, todayReview=18)
        self.apply(self.get(), deckNew=3, todayNew=1)
        self.assertEqual(self.available(), 1)
        self.apply(self.get(), todayNew=None)
        self.assertEqual(self.available(), 3)
        self.apply(self.get(), deckNew=None)
        self.assertEqual(self.available(), 7)
        self.assertEqual(col.db.all("select * from cards order by id"), before)
        self.assertEqual(col.db.scalar("select count(*) from revlog"), 0)

    def test_review_queue_and_native_deck_options(self):
        col = self.col
        for cid in col.find_cards("deck:Course"):
            card = col.get_card(cid)
            card.type = card.queue = 2
            card.due, card.ivl = col.sched.today, 4
            col.update_card(card)
        self.apply(self.get(), deckReview=4, todayReview=1)
        native = col.decks.get_deck_configs_for_update(self.did).current_deck.limits
        self.assertEqual((native.review, native.review_today, native.review_today_active), (4, 1, True))
        def due_reviews():
            return next(d.review_count for d in col.sched.deck_due_tree().children if d.deck_id == self.did)
        self.assertEqual(due_reviews(), 1)
        self.apply(self.get(), todayReview=None)
        self.assertEqual(due_reviews(), 4)
        self.apply(self.get(), deckReview=None)
        self.assertEqual(due_reviews(), 7)

    def test_stale_edits_day_change_and_expired_values(self):
        first, stale = self.get(), self.get()
        self.apply(first, todayNew=2, todayReview=8)
        with self.assertRaisesRegex(ValueError, "changed"):
            self.apply(stale, deckNew=4)
        current = self.get()
        with patch.object(type(self.col.sched), "today", new_callable=PropertyMock,
                          return_value=self.col.sched.today + 1):
            self.assertIsNone(self.get()["overrides"]["todayNew"])
            self.assertIsNone(self.get()["overrides"]["todayReview"])
            with self.assertRaisesRegex(ValueError, "day changed"):
                self.apply(current, deckNew=5)

    def test_shared_limits_and_overrides_update_atomically(self):
        col = self.col
        peer = col.decks.id("Other course")
        separate = col.decks.id("Independent")
        different = col.decks.add_config_returning_id("Independent")
        col.decks.set_config_id_for_deck_dict(col.decks.get(separate), different)
        for did in (peer, separate):
            for i in range(6):
                note = col.new_note(col.models.by_name("Basic"))
                note.fields = [str(i), "back"]
                col.add_note(note, did)
        config = col.decks.get_config(1)
        config["maxTaken"] = 41
        col.decks.update_config(config)
        before = col.db.all("select * from cards order by id")
        source = self.get()
        self.assertEqual(source["presetDecks"], 3)
        self.assertEqual(options(col, separate)["presetDecks"], 1)
        original = options(col, separate)["presetNew"]
        operation = {"ticket": source["ticket"], "preset": {"new": 2, "review": 45},
                     "overrides": {**source["overrides"], "todayNew": 1}}
        save(col, operation)
        self.assertEqual(self.available(), 1)
        self.assertEqual(col.decks.get_config(1)["maxTaken"], 41)
        self.assertEqual(options(col, peer)["presetReview"], 45)
        self.assertEqual(options(col, separate)["presetNew"], original)
        peer_queue = next(d.new_count for d in col.sched.deck_due_tree().children if d.deck_id == peer)
        self.assertEqual(peer_queue, 2)
        step = col.undo_status().last_step
        save(col, operation)
        self.assertEqual(col.undo_status().last_step, step)
        col.undo()
        self.assertEqual(self.available(), 7)
        self.assertEqual(options(col, peer)["presetNew"], source["presetNew"])
        self.assertEqual(self.get()["overrides"], source["overrides"])
        col.redo()
        self.assertEqual(self.available(), 1)
        self.assertEqual(col.db.all("select * from cards order by id"), before)
        self.assertEqual(col.db.scalar("select count(*) from revlog"), 0)

    def test_stale_shared_preset_and_membership(self):
        first, stale = self.get(), self.get()
        args = {"preset": {"new": 2, "review": 45}, "overrides": first["overrides"]}
        save(self.col, {**args, "ticket": first["ticket"]})
        with self.assertRaisesRegex(ValueError, "changed"):
            save(self.col, {**args, "ticket": stale["ticket"]})
        source = self.get()
        self.col.decks.id("Added after preview")
        with self.assertRaisesRegex(ValueError, "changed"):
            save(self.col, {**args, "preset": {"new": 4, "review": 50}, "ticket": source["ticket"]})
        self.apply(source, deckNew=5)
        self.assertEqual(self.get()["presetNew"], 2)

    def test_other_preset_limit_and_desired_retention_survive_partial_edit(self):
        config = self.col.decks.get_config(1)
        config["rev"]["perDay"] = 1234
        self.col.decks.update_config(config)
        deck = self.col._backend.get_deck(self.did)
        deck.normal.desired_retention = 0.91
        self.col._backend.update_deck(deck)
        source = self.get()
        self.assertEqual(source["presetReview"], 1234)
        save(self.col, {"ticket": source["ticket"], "preset": {"new": 4}, "overrides": source["overrides"]})
        self.assertEqual(self.get()["presetReview"], 1234)
        self.assertAlmostEqual(self.col._backend.get_deck(self.did).normal.desired_retention, 0.91, places=5)
        self.assertEqual(self.available(), 4)

    def test_invalid_preset_never_applies_deck_override(self):
        source = self.get()
        for preset in (None, {}, {"new": True, "review": 3}, {"new": -1, "review": 3},
                       {"new": 10000, "review": 6}):
            with self.assertRaises(ValueError):
                save(self.col, {"ticket": source["ticket"], "preset": preset,
                                "overrides": {**source["overrides"], "todayNew": 0}})
        self.assertEqual(self.available(), 7)

    def test_invalid_input_and_filtered_deck(self):
        source = self.get()
        for value in (-1, True, 2.5, 10000):
            with self.assertRaises(ValueError):
                self.apply(source, deckReview=value)
        filtered = self.col.decks.new_filtered("Practice")
        with self.assertRaisesRegex(ValueError, "regular deck"):
            options(self.col, filtered)
