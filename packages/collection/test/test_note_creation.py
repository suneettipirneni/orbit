import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from editor_fields import set_field_pin
from note_creation import create_note, create_next_note
from creation_oracle import creation_options


class NoteCreation(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.col = Collection(str(Path(tmp.name) / "collection.anki2"))
        self.addCleanup(self.col.close)

    def draft(self, name, fields):
        options = creation_options(self.col)
        model = next(m for m in options["models"] if m["name"] == name)
        return dict(guid=options["guid"], modelId=model["id"], deckId=1, fields=fields,
                    names=[f["name"] for f in model["fields"]], tags="science astronomy")

    def test_templates_and_retry(self):
        cases = [("Basic", ["Why?", "Because."], 1),
                 ("Basic (and reversed card)", ["Question", "Answer"], 2),
                 ("Cloze", ["{{c1::One}} and {{c2::two}}", ""], 2)]
        for name, fields, count in cases:
            args = self.draft(name, fields)
            create_note(self.col, args)
            create_note(self.col, args)
            ids = self.col.db.list("select id from notes where guid=?", args["guid"])
            self.assertEqual(len(ids), 1)
            self.assertEqual(len(self.col.get_note(ids[0]).card_ids()), count)

    def test_repeat_entry_uses_persisted_fields_tags_and_retry_identity(self):
        args = self.draft("Basic", ["First", "<b>Shared source</b>"])
        set_field_pin(self.col, args["modelId"], "Back", True)
        result = create_next_note(self.col, args).value
        self.assertNotEqual(result["guid"], args["guid"])
        self.assertEqual(result["values"], ["", "<b>Shared source</b>"])
        self.assertCountEqual(result["tags"], ["science", "astronomy"])
        create_next_note(self.col, args)
        self.assertEqual(self.col.note_count(), 1)
        set_field_pin(self.col, args["modelId"], "Back", False)
        next_args = {**args, "guid": result["guid"], "fields": ["Second", result["values"][1]]}
        second = create_next_note(self.col, next_args).value
        self.assertEqual(second["values"], ["", ""])
        self.assertEqual(self.col.note_count(), 2)
        self.assertFalse(self.col.models.get(args["modelId"])["flds"][1]["sticky"])
        with self.assertRaisesRegex(ValueError, "field changed"):
            set_field_pin(self.col, args["modelId"], "Removed", True)

    def test_stale_model_and_missing_cloze(self):
        args = self.draft("Cloze", ["Plain text", ""])
        with self.assertRaisesRegex(ValueError, "cloze"):
            create_note(self.col, args)
        with self.assertRaisesRegex(ValueError, "note type changed"):
            create_note(self.col, {**args, "names": list(reversed(args["names"]))})
        self.assertEqual(self.col.note_count(), 0)
