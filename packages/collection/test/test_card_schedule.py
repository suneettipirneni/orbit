import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from card_schedule import apply_schedule, rows_for, scope, undo_schedule


class BrowserScheduling(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.col = Collection(str(Path(temp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)
        for front in ("Mercury", "Venus", "Earth", "Mars"):
            note = self.col.new_note(self.col.models.by_name("Basic"))
            note.fields = [front, "A terrestrial planet"]
            self.col.add_note(note, 1)
        self.ids = self.col.find_cards("", order="c.id asc")

    def ticket(self, *ids):
        return scope(self.col, list(ids))["ticket"]

    def apply(self, ticket, action, **options):
        return apply_schedule(self.col, ticket, {"action": action, **options})

    def test_due_range_interval_and_undo(self):
        a, b, c, _ = self.ids
        original = rows_for(self.col, self.ids)
        ticket = self.ticket(a, a, c)
        with self.assertRaisesRegex(ValueError, "day offset"):
            self.apply(ticket, "due", days="someday")
        result = self.apply(ticket, "due", days="3-7!")
        self.assertEqual((result.count, result.can_undo), (2, True))
        today = self.col.sched.today
        for cid in (a,c):
            card = self.col.get_card(cid)
            self.assertTrue(3 <= card.ivl <= 7)
            self.assertEqual(card.due, today + card.ivl)
        self.assertEqual(self.col.get_card(b).type, 0)
        undo_schedule(self.col, ticket)
        undo_schedule(self.col, ticket)
        self.assertEqual(rows_for(self.col, self.ids), original)

    def test_all_ratings_retry_and_protected_undo(self):
        for index, rating in enumerate(("Again", "Hard", "Good", "Easy")):
            cid = self.ids[index]
            ticket = self.ticket(cid)
            self.apply(ticket, "grade", rating=rating)
            again = self.apply(ticket, "grade", rating=rating)
            self.assertTrue(again.can_undo)
            self.assertEqual(self.col.db.list("select ease from revlog where cid=?",cid), [index+1])
        self.col.sched.suspend_cards([self.ids[0]])
        with self.assertRaisesRegex(ValueError, "newer undo"):
            undo_schedule(self.col, ticket)
        self.assertEqual(self.col.get_card(self.ids[0]).queue, -1)

    def test_reset_preserves_review_log_and_respects_counts(self):
        a = self.ids[0]
        self.apply(self.ticket(a), "grade", rating="Easy")
        initial = rows_for(self.col,[a])
        for reset in (False, True):
            ticket = self.ticket(a)
            self.apply(ticket, "reset", resetCounts=reset, restorePosition=True)
            card = self.col.get_card(a)
            self.assertEqual((card.type, card.reps), (0, int(not reset)))
            self.assertTrue(self.col.db.scalar("select count(*) from revlog where cid=? and ease=4",a))
            undo_schedule(self.col, ticket)
            self.assertEqual(rows_for(self.col,[a]), initial)

    def test_reposition_mixed_scope_and_stale_selection(self):
        a, b, c, d = self.ids
        self.apply(self.ticket(b), "due", days="9!")
        before = rows_for(self.col, self.ids)
        batch = scope(self.col,[c,b,a])
        self.assertEqual((batch["states"], batch["eligible"]), ([2,0,1,0],2))
        result = self.apply(batch["ticket"], "reposition", start=23, step=3, random=False, shift=False)
        self.assertEqual(result.count, 2)
        self.assertEqual([self.col.get_card(i).due for i in (c,a)], [23,26])
        self.assertEqual(self.col.get_card(b).ivl,9)
        undo_schedule(self.col,batch["ticket"])
        self.assertEqual(rows_for(self.col,self.ids),before)
        stale = self.ticket(a,d)
        self.col.sched.suspend_cards([d])
        with self.assertRaisesRegex(ValueError,"schedules changed"):
            self.apply(stale,"due",days="0")
        self.assertEqual(self.col.get_card(a).type,0)
        with self.assertRaisesRegex(ValueError,"current collection"):
            self.apply("unknown","due",days="7")

    def test_reposition_randomize_and_shift(self):
        a,b,c,d = self.ids
        original = rows_for(self.col,self.ids)
        ticket = self.ticket(a,c)
        self.apply(ticket, "reposition", start=1, step=2, random=True, shift=True)
        self.assertEqual({self.col.get_card(i).due for i in (a,c)}, {1,3})
        for cid in (b,d):
            self.assertGreater(self.col.get_card(cid).due, next(row[4] for row in original if row[0]==cid))
        undo_schedule(self.col,ticket)
        self.assertEqual(rows_for(self.col,self.ids), original)

    def test_deleted_card_and_profile_isolation(self):
        a,b,*_ = self.ids
        ticket = self.ticket(a,b)
        with tempfile.TemporaryDirectory() as tmp:
            other = Collection(str(Path(tmp)/"other.anki2"))
            try:
                with self.assertRaisesRegex(ValueError, "current collection"):
                    apply_schedule(other,ticket,{"action":"due","days":"7"})
            finally:
                other.close()
        self.col.remove_notes([self.col.get_card(b).nid])
        with self.assertRaisesRegex(ValueError,"no longer exist"):
            self.apply(ticket,"grade",rating="Good")
        self.assertEqual(self.col.get_card(a).reps,0)
