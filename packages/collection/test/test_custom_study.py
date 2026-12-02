import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection
from anki.scheduler_pb2 import CardAnswer
sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))

import custom_study as study


class CustomStudyTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.col = Collection(str(Path(directory.name) / "test.anki2"))
        self.addCleanup(self.col.close)
        self.deck = self.col.decks.id("Astronomy")
        self.child = self.col.decks.id("Astronomy::Stars")
        self.a = self.card(self.deck, "Venus", ["planets"])
        self.b = self.card(self.child, "Jupiter", ["planets", "giant"])
        self.star = self.card(self.child, "Vega", ["stars"])
        self.outside = self.card(self.col.decks.id("Other"), "Earth", ["planets"])

    def card(self, deck, front, tags):
        n = self.col.new_note(self.col.models.by_name("Basic"))
        n.fields = [front, "Answer"]
        n.tags = tags
        self.col.add_note(n, deck)
        return n.card_ids()[0]

    def args(self, mode, amount, **extra):
        return dict(mode=mode, amount=amount, ticket=study.options(self.col,self.deck)["ticket"], **extra)

    def test_signed_limits_defaults_idempotency_and_undo(self):
        defaults = study.options(self.col,self.deck)
        self.assertEqual(defaults["newCards"], [1,2])
        self.assertEqual({t["name"] for t in defaults["tags"]}, {"planets","giant","stars"})
        for mode, key, delta in [("newLimit","newToday",4), ("reviewLimit","revToday",-3)]:
            before = self.col.decks.get(self.deck)[key][1]
            args = self.args(mode,delta)
            first = study.apply(self.col,args)
            self.assertTrue(first.value["canUndo"])
            self.assertEqual(self.deck, first.value["deckId"])
            self.assertEqual(study.apply(self.col,args).value, first.value)
            self.assertEqual(self.col.decks.get(self.deck)[key][1], before-delta)
            defaults = self.col.sched.custom_study_defaults(self.deck)
            self.assertEqual(study.options(self.col,self.deck)[mode], defaults.extend_new if mode=="newLimit" else defaults.extend_review)
            study.tickets.undo(self.col,args["ticket"])
            self.assertEqual(self.col.decks.get(self.deck)[key][1], before)
            with self.assertRaises(ValueError):
                study.apply(self.col,args)

    def test_cram_tag_scope_and_preview(self):
        args = self.args("cram",20,kind="new",include=["planets"],exclude=["giant"])
        result = study.apply(self.col,args).value
        did = result["deckId"]
        self.assertEqual(result["cards"],1)
        self.assertEqual(self.col.get_card(self.a).did,did)
        self.assertEqual(self.col.get_card(self.a).odid,self.deck)
        self.assertEqual(self.col.get_card(self.b).did,self.child)
        self.assertNotEqual(self.col.get_card(self.outside).did,did)
        with self.assertRaises(ValueError):
            study.options(self.col,did)
        self.assertTrue(study.options(self.col,self.deck)["existingSession"])
        study.tickets.undo(self.col,args["ticket"])
        self.assertEqual(self.col.get_card(self.a).did,self.deck)
        for mode, extra in [("preview",{}),("cram",dict(kind="all",include=[],exclude=[]))]:
            args=self.args(mode, 1 if mode=="preview" else 4, **extra)
            result = study.apply(self.col,args).value
            self.assertEqual(result["cards"],3)
            self.assertFalse(self.col.decks.get(result["deckId"])["resched"])
            study.tickets.undo(self.col,args["ticket"])

    def test_rebuild_includes_tags_of_borrowed_cards_and_restores_previous_session(self):
        col = self.col
        first = study.apply(col, self.args("preview",1)).value
        args = self.args("cram",10,kind="new",include=["stars"],exclude=[])
        rebuilt = study.apply(col,args).value
        self.assertEqual(first["deckId"], rebuilt["deckId"])
        self.assertEqual(rebuilt["cards"],1)
        rules = study.options(col,self.deck)["tags"]
        self.assertTrue(next(t["include"] for t in rules if t["name"] == "stars"))
        self.assertEqual(col.get_card(self.star).did, first["deckId"])
        study.tickets.undo(col,args["ticket"])
        self.assertEqual(col.decks.card_count(first["deckId"],True),3)

    def test_due_ahead_forgotten_and_all_review(self):
        col = self.col
        col.sched.set_due_date([self.a],"0")
        col.sched.set_due_date([self.b],"3")
        for mode, days, opts, expected in [
            ("ahead",5,{}, {self.a,self.b}),
            ("cram",20,dict(kind="due",include=[],exclude=[]),{self.a}),
            ("cram",20,dict(kind="review",include=[],exclude=[]),{self.a,self.b}),
        ]:
            args = self.args(mode,days,**opts)
            did = study.apply(col,args).value["deckId"]
            self.assertEqual(set(col.db.list("select id from cards where did=?",did)),expected)
            study.tickets.undo(col,args["ticket"])
        col.decks.select(self.deck)
        q = col.sched.get_queued_cards().cards[0]
        card = col.get_card(q.card.id)
        card.start_timer()
        col.sched.answer_card(col.sched.build_answer(card=card,states=q.states,rating=CardAnswer.AGAIN))
        # Make the just-failed card eligible after its learning step.
        col.sched.set_due_date([card.id],"0")
        args=self.args("forgotten",1)
        did=study.apply(col,args).value["deckId"]
        self.assertEqual(col.get_card(card.id).did,did)

    def test_errors_retries_and_concurrent_changes(self):
        args=self.args("forgotten",1)
        with self.assertRaisesRegex(Exception,"No cards matched"):
            study.apply(self.col,args)
        with self.assertRaises(ValueError):
            study.apply(self.col,args | {"amount":31})
        with self.assertRaisesRegex(ValueError,"tag"):
            study.apply(self.col,args | dict(mode="cram", kind="new", include=["stars"],exclude=["stars"]))
        pending=self.args("preview",1)
        study.apply(self.col,args | {"mode":"preview"})
        with self.assertRaisesRegex(ValueError,"session changed"):
            study.apply(self.col,pending)
        self.col.decks.id("Another deck")
        with self.assertRaisesRegex(ValueError,"newer undo"):
            study.tickets.undo(self.col,args["ticket"])
