import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection
from anki.scheduler_pb2 import CardAnswer

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from filtered_decks import build, options
from creation_oracle import copy_draft
from note_creation import create_note


class NoteCopy(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)

    def add(self, model, fields):
        note = self.col.new_note(self.col.models.by_name(model))
        note.fields = fields
        note.tags = ["science::astronomy", "stars"]
        self.col.add_note(note, 1)
        return self.col.get_note(note.id)

    def save(self, draft):
        model = next(m for m in draft["models"] if m["id"] == draft["modelId"])
        create_note(self.col, dict(guid=draft["guid"], modelId=model["id"],
                    deckId=draft["deckId"], names=[f["name"] for f in model["fields"]],
                    fields=draft["copy"]["values"], tags=" ".join(draft["copy"]["tags"])))
        return self.col.get_note(self.col.db.scalar("select id from notes where guid=?", draft["guid"]))

    def test_filtered_reverse_card_copies_home_content_and_no_schedule(self):
        col = self.col
        source = self.add("Basic (and reversed card)", ["<b>星</b>", '<img src="star.png"> [sound:star.mp3]'])
        front, reverse = sorted(source.cards(), key=lambda c: c.ord)
        second_deck = col.decks.id("Astronomy")
        col.set_deck([reverse.id], second_deck)
        col._backend.grade_now(card_ids=[reverse.id], rating=CardAnswer.EASY)
        filtered = options(col, 0)["draft"] | {"name": "Practice", "terms": [
            dict(search=f"cid:{reverse.id}", limit=1, order=5)]}
        self.assertEqual(build(col, filtered).id, col.get_card(reverse.id).did)
        source_rows = lambda: col.db.all("select * from cards where nid=? order by ord", source.id)
        reviews = lambda: col.db.all("select * from revlog order by id")
        schedule, log, undo = source_rows(), reviews(), col.undo_status()
        self.assertTrue(log)
        from_note = copy_draft(col, {"noteId": source.id})
        draft = copy_draft(col, {"cardId": reverse.id})
        self.assertEqual(from_note["deckId"], front.did)
        self.assertEqual(draft["deckId"], second_deck)
        self.assertEqual(len({draft["guid"], from_note["guid"], source.guid}), 3)
        self.assertEqual(draft["copy"]["values"], source.fields)
        self.assertEqual(draft["copy"]["tags"], source.tags)
        self.assertEqual((col.note_count(), col.undo_status()), (1, undo))
        copied = self.save(draft)
        self.assertEqual(copied.id, self.save(draft).id)
        self.assertEqual((col.note_count(), copied.fields, copied.tags), (2, source.fields, source.tags))
        self.assertTrue(set(source.card_ids()).isdisjoint(copied.card_ids()))
        self.assertEqual(len(copied.card_ids()), 2)
        self.assertTrue(all((c.did, c.odid, c.queue, c.type, c.reps, c.ivl, c.flags)
                            == (second_deck, 0, 0, 0, 0, 0, 0) for c in copied.cards()))
        self.assertEqual((source_rows(), reviews()), (schedule, log))

    def test_edited_cloze_copy_regenerates_only_its_own_ordinals(self):
        source = self.add("Cloze", ["{{c1::Mira}} and {{c2::Rigel}}", "<i>Stars</i>"])
        draft = copy_draft(self.col, {"noteId": source.id})
        draft["copy"]["values"][0] = "{{c2::Rigel}} and {{c4::Betelgeuse}}"
        copied = self.save(draft)
        self.assertCountEqual([c.ord for c in copied.cards()], [1, 3])
        self.assertCountEqual([c.ord for c in source.cards()], [0, 1])
        self.assertEqual(self.col.get_note(source.id).fields, source.fields)
        self.col.undo()
        self.assertEqual(self.col.note_count(), 1)
        self.assertEqual(self.col.get_note(source.id).card_ids(), source.card_ids())
