import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from editor_oracle import editable_note
from note_editor import save_note


class EditorRoundTrip(unittest.TestCase):
    def test_edit_preserves_siblings_markup_and_concurrent_changes(self):
        with tempfile.TemporaryDirectory() as folder:
            path = str(Path(folder) / "collection.anki2")
            col = Collection(path)
            try:
                note = col.new_note(col.models.by_name("Basic (and reversed card)"))
                note["Front"] = '<div lang="ja">海<img src="ocean.jpg"></div>[sound:ocean.mp3]'
                note["Back"] = "Sea"
                col.add_note(note, 1)
                ids = sorted(note.card_ids())
                card = col.get_card(ids[0])
                scheduling = (card.queue, card.due, card.reps)
                original = editable_note(col, ids[1])
                self.assertEqual(original["cardCount"], 2)
                self.assertEqual([field["name"] for field in original["fields"]], ["Front", "Back"])
                save_note(col, note.id, original["revision"], [note["Front"], "<b>Ocean</b>"], "geography::water")
                with self.assertRaisesRegex(ValueError, "changed in the collection"):
                    save_note(col, note.id, original["revision"], ["Stale change", "Stale answer"], "")
            finally:
                col.close()
            col = Collection(path)
            try:
                updated = col.get_note(note.id)
                self.assertEqual(updated.fields, [note["Front"], "<b>Ocean</b>"])
                self.assertEqual(updated.tags, ["geography::water"])
                self.assertEqual(sorted(updated.card_ids()), ids)
                reopened = col.get_card(card.id)
                self.assertEqual((reopened.queue, reopened.due, reopened.reps), scheduling)
            finally:
                col.close()


if __name__ == "__main__":
    unittest.main()
