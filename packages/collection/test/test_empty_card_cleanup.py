from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest

from anki.collection import Collection
sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
import empty_card_cleanup as cleanup


def make_empty(col, front, back):
    note = col.new_note(col.models.by_name("Basic (and reversed card)"))
    note.fields = ["Front", "Back"]
    col.add_note(note, 1)
    note.fields = [front, back]
    col.update_note(note)
    return note


class EmptyCleanup(unittest.TestCase):
    def test_preserve_last_card_then_undo_and_remove_orphans(self):
        with TemporaryDirectory() as directory, closing(Collection(str(Path(directory) / "collection.anki2"))) as col:
            partial = make_empty(col, "Answer", "")
            blank = make_empty(col, "", "")
            before = sorted(col.find_cards(""))
            preview = cleanup.preview(col)
            ticket = preview["ticket"]
            first = next(r["cards"][0] for r in preview["rows"] if r["noteId"] == blank.id)
            _, receipt = cleanup.remove(col, ticket, True)
            self.assertEqual(receipt, {"cards": 2, "notes": 0, "canUndo": True})
            self.assertEqual(col.get_note(blank.id).card_ids(), [first])
            self.assertEqual(col.get_note(partial.id).fields, ["Answer", ""])
            self.assertEqual(cleanup.remove(col, ticket, True)[1], receipt)
            cleanup.tickets.undo(col, ticket)
            self.assertEqual(sorted(col.find_cards("")), before)
            ticket = cleanup.preview(col)["ticket"]
            _, receipt = cleanup.remove(col, ticket, False)
            self.assertEqual(receipt, {"cards": 3, "notes": 1, "canUndo": True})
            self.assertEqual(col.find_notes(""), [partial.id])
            self.assertEqual(cleanup.preview(col), {"rows": [], "ticket": None})

    def test_stale_and_foreign_reports_cannot_delete_cards(self):
        with TemporaryDirectory() as directory, closing(Collection(str(Path(directory) / "collection.anki2"))) as col:
            note = make_empty(col, "Answer", "")
            ticket = cleanup.preview(col)["ticket"]
            with closing(Collection(str(Path(directory) / "other.anki2"))) as other:
                with self.assertRaises(ValueError):
                    cleanup.remove(other, ticket, False)
            before = sorted(col.find_cards(""))
            note.fields = ["Changed but still has an empty card", ""]
            col.update_note(note)
            with self.assertRaisesRegex(ValueError, "changed"):
                cleanup.remove(col, ticket, False)
            self.assertEqual(sorted(col.find_cards("")), before)
