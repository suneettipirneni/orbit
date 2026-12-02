import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection
from anki.cards import Card
from anki.scheduler_pb2 import CardAnswer
package = Path(__file__).resolve().parents[1]
sys.path.extend([str(package / "test/oracle"), str(package.parent / "anki-renderer/test/oracle")])
from collection_snapshot import allow_snapshot_readers
from filtered_decks import build, manage, options


def preview(col, args):
    result = subprocess.check_output(
        ["node", "--input-type=module", "-e",
         "import {previewFilter} from '@orbit/collection/filtered-sample'; "
         "console.log(JSON.stringify(await previewFilter(process.argv[1], JSON.parse(process.argv[2]))))",
         col.path, json.dumps(args)], cwd=package, text=True)
    return json.loads(result)



class FilteredDecks(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)
        allow_snapshot_readers(self.col)
        for i, tag in enumerate(["red", "red", "red", "green", "green"]):
            note = self.col.new_note(self.col.models.by_name("Basic"))
            note.fields = [f"Question {i}", f"Answer {i}"]
            note.tags = [tag]
            self.col.add_note(note, 1)
        self.draft = options(self.col, 0)["draft"] | {"name": "Focus", "terms": [
            dict(search="tag:red", limit=2, order=5), dict(search="tag:green", limit=1, order=5)]}

    def test_preview_build_edit_and_return(self):
        col, args = self.col, self.draft
        homes = col.db.all("select id,did,due,ivl from cards order by id")
        undo = col.undo_status()
        rows = preview(col, args)
        self.assertEqual(rows["total"], 3)
        self.assertEqual([r["answer"] for r in rows["rows"]], ["Answer 0", "Answer 1", "Answer 3"])
        self.assertEqual(col.undo_status(), undo)
        self.assertEqual(col.db.all("select id,did,due,ivl from cards order by id"), homes)
        did = build(col, args).id
        self.assertEqual(col.db.list("select id from cards where did=? order by due", did),
                         [r["id"] for r in rows["rows"]])
        edited = options(col, did)["draft"] | {"name":"Evening", "reschedule":False, "hard":120}
        edited["terms"][0]["limit"] = 1
        self.assertEqual(preview(col, edited)["total"], 2)
        self.assertEqual(build(col, edited).id, did)
        self.assertFalse(options(col, did)["draft"]["reschedule"])
        with self.assertRaisesRegex(ValueError, "changed"):
            build(col, edited)
        manage(col, did, "empty")
        self.assertEqual(col.db.all("select id,did,due,ivl from cards order by id"), homes)
        self.assertEqual(manage(col, did, "rebuild").count, 2)
        col.undo()
        self.assertEqual(col.db.all("select id,did,due,ivl from cards order by id"), homes)

    def test_eligibility_errors_and_empty(self):
        col, args = self.col, self.draft
        cid = col.find_cards("tag:green")[0]
        col.sched.suspend_cards([cid])
        other = args | {"name":"Other", "terms":[dict(search="tag:red", limit=2, order=5)]}
        build(col, other)
        self.assertEqual(preview(col,args)["total"],2)
        with self.assertRaisesRegex(ValueError,"exists"):
            build(col, other)
        args["terms"] = [dict(search="tag:missing",limit=5,order=1)]
        self.assertEqual(preview(col,args)["total"],0)
        with self.assertRaises(Exception):
            build(col,args)
        self.assertIsNone(col.decks.by_name("Focus"))
        self.assertTrue(build(col,args | {"allowEmpty":True}).id)
        with self.assertRaisesRegex(ValueError,"filtered"):
            manage(col,1,"empty")

    def test_review_with_and_without_rescheduling(self):
        col = self.col
        for reschedule in (False, True):
            args = self.draft | {"reschedule": reschedule, "name": str(reschedule)}
            did = build(col, args).id
            col.decks.select(did)
            q = col.sched.get_queued_cards().cards[0]
            card = Card(col, backend_card=q.card)
            original_due = card.odue
            card.start_timer()
            col.sched.answer_card(col.sched.build_answer(card=card, states=q.states, rating=CardAnswer.EASY))
            reviewed = col.get_card(card.id)
            self.assertEqual(reviewed.did, 1)
            if reschedule:
                self.assertGreater(reviewed.ivl, 0)
                self.assertEqual(reviewed.type, 2)
            else:
                self.assertEqual((reviewed.ivl, reviewed.due, reviewed.type), (0, original_due, 0))
            manage(col, did, "empty")
