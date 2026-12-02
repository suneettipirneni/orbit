import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection
from anki.scheduler_pb2 import CardAnswer

sys.path.insert(0,str(Path(__file__).resolve().parent / "oracle"))
from collection_api import pin_deck
from deck_organization import options, organize, tickets
from filtered_decks import options as filter_options, build


class DeckOrganization(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name)/"collection.anki2"))
        self.addCleanup(self.col.close)
        self.src = self.col.decks.id("Science")
        self.child = self.col.decks.id("Science::Planets")
        self.dest = self.col.decks.id("Archive")
        note = self.col.new_note(self.col.models.by_name("Basic"))
        note.fields = ["Which planet has rings?", "Saturn"]
        self.col.add_note(note,self.child)
        self.cid = note.card_ids()[0]
        self.col._backend.grade_now(card_ids=[self.cid],rating=CardAnswer.EASY)

    def draft(self, name, parent=None, deck=None):
        return {"ticket":options(self.col,deck or self.src)["ticket"],"name":name,
                "parentId":parent,"parentPath":self.col.decks.name(parent) if parent else ""}

    def test_move_branch_preserves_collection_and_undo(self):
        col = self.col
        pin_deck(col,self.child,True)
        card = col.db.first("select * from cards where id=?",self.cid)
        history = col.db.all("select * from revlog where cid=?",self.cid)
        draft = self.draft("Astronomy",self.dest)
        changed = organize(col,draft)
        self.assertEqual(changed.path,"Archive::Astronomy")
        self.assertTrue(changed.can_undo)
        self.assertEqual(col.decks.id_for_name("Archive::Astronomy::Planets"),self.child)
        self.assertEqual(options(col,self.src)["parentId"],self.dest)
        self.assertEqual(col.db.first("select * from cards where id=?",self.cid),card)
        self.assertEqual(col.db.all("select * from revlog where cid=?",self.cid),history)
        self.assertEqual(col.get_config("orbitPinnedDecks"),[self.child])
        last_step = col.undo_status().last_step
        self.assertTrue(organize(col,draft).can_undo)
        self.assertEqual(col.undo_status().last_step,last_step)
        tickets.undo(col,draft["ticket"])
        tickets.undo(col,draft["ticket"])
        self.assertEqual(col.decks.id_for_name("Science::Planets"),self.child)
        with self.assertRaisesRegex(ValueError,"already applied"):
            organize(col,draft)

    def test_move_to_root_and_case_only_rename(self):
        col = self.col
        self.assertEqual(organize(col,self.draft("Planets",deck=self.child)).path,"Planets")
        self.assertEqual(organize(col,self.draft("science")).path,"science")
        self.assertEqual(col.decks.id_for_name("science"),self.src)

    def test_destinations_and_stale_changes(self):
        col = self.col
        source = options(col,self.src)
        self.assertEqual(source["descendants"],[{"id":self.child,"path":"Science::Planets"}])
        self.assertTrue({self.src,self.child}.isdisjoint(p["id"] for p in source["parents"]))
        for dest in [self.src,self.child]:
            with self.assertRaisesRegex(ValueError,"outside this branch"):
                organize(col,self.draft("Moved",dest))
        with self.assertRaisesRegex(ValueError,"already exists"):
            organize(col,self.draft("archive"))
        for name in ["  ", "a::b", "A\x1fB",":"]:
            with self.assertRaises(ValueError):
                organize(col,self.draft(name))
        moved = self.draft("Moved",self.dest)
        col.decks.rename(self.dest,"Storage")
        with self.assertRaisesRegex(ValueError,"destination changed"):
            organize(col,moved)
        moved = self.draft("Moved")
        col.decks.id("Science::Stars")
        with self.assertRaisesRegex(ValueError,"hierarchy changed"):
            organize(col,moved)
        self.assertEqual(col.decks.name(self.src),"Science")

    def test_filtered_deck_with_borrowed_cards(self):
        col = self.col
        args = filter_options(col,0)["draft"] | {"name":"Practice","terms":[{"search":"deck:Science","limit":10,"order":0}]}
        filtered = build(col,args).id
        self.assertNotIn(filtered,[p["id"] for p in options(col,self.src)["parents"]])
        with self.assertRaisesRegex(ValueError,"regular parent"):
            organize(col,self.draft("Wrong",filtered))
        self.assertEqual(organize(col,self.draft("Daily",self.dest,filtered)).path,"Archive::Daily")
        self.assertEqual((col.get_card(self.cid).did,col.get_card(self.cid).odid),(filtered,self.child))

    def test_undo_does_not_reverse_newer_work(self):
        draft = self.draft("Moved")
        organize(self.col,draft)
        self.col.decks.id("Private")
        with self.assertRaisesRegex(ValueError,"newer undo"):
            tickets.undo(self.col,draft["ticket"])
        self.assertFalse(organize(self.col,draft).can_undo)
        self.assertEqual(self.col.decks.name(self.src),"Moved")
