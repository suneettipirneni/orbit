from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
import json
import sys
import unittest

from anki.collection import Collection
from anki.import_export_pb2 import ImportResponse

root = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(root / "packages/collection/test/oracle"), str(root / "apps/desktop/test")]
from text_import import apply_mapped_notes, report
from text_import_commands import TextImports


class TextImportTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.path = Path(self.folder.name, "mapped.json")
        self.receipt = self.path.with_suffix(".pb")
        self.col = Collection(str(self.path.with_suffix(".anki2")))
        self.addCleanup(self.col.close)
        self.model = self.col.models.by_name("Basic")
        self.fields = ["Front", "Back"]
        self.mid = self.model["id"]
        self.path.write_text(json.dumps({
            "default_notetype": self.mid, "default_deck": 1,
            "dupe_resolution": "Duplicate", "match_scope": "NotetypeAndDeck",
            "notes": [{"fields": ["Question", "Answer"], "tags": ["stars"]}],
        }))

    def test_mapped_commit_and_undo(self):
        apply_mapped_notes(self.col, self.path, self.mid, self.fields, 1, self.receipt)
        log = ImportResponse.Log.FromString(self.receipt.read_bytes())
        self.assertEqual(report(log)["found"], 1)
        self.assertEqual(list(log.new[0].fields), ["Question", "Answer"])
        self.assertEqual(self.col.card_count(), 1)
        self.assertEqual(self.col.get_config("csvDuplicateResolution"), 2)
        self.assertEqual(self.col.get_config("matchScope"), 1)
        self.col.undo()
        self.assertEqual(self.col.note_count(), 0)

    def test_stale_destinations_refuse_before_mutating(self):
        existing = self.col.new_note(self.model)
        existing.fields = ["Already here", "Local answer"]
        self.col.add_note(existing, 1)
        undo = self.col.undo_status()
        for model_id, fields, deck, error in [
            (self.mid, ["Back","Front"], 1, "note type"),
            (1234, self.fields, 1, "note type"),
            (self.mid, self.fields, 1234, "deck"),
        ]:
            with self.assertRaisesRegex(ValueError, error):
                apply_mapped_notes(self.col, self.path, model_id, fields, deck, self.receipt)
            self.assertEqual(self.col.note_count(), 1)
            self.assertEqual(self.col.undo_status(), undo)

    def test_failed_receipt_keeps_import_and_prior_undo_history(self):
        prior = self.col.new_note(self.model)
        prior.fields = ["Earlier edit", "Local note"]
        self.col.add_note(prior, 1)
        with patch("builtins.open") as output:
            output.return_value.__enter__.return_value.write.side_effect = OSError("disk full")
            _, receipt = apply_mapped_notes(self.col, self.path, self.mid, self.fields, 1, self.receipt)
        self.assertEqual(receipt, {"found": 1, "detailsSaved": False})
        self.assertEqual(self.col.note_count(), 2)
        self.col.undo()
        self.assertEqual(self.col.find_notes(""), [prior.id])
        self.col.undo()
        self.assertEqual(self.col.note_count(), 0)

    def test_collection_reopen_expires_import_context(self):
        mw = SimpleNamespace(col=self.col, pm=SimpleNamespace(name="Test"))
        with patch("text_import_commands.gui_hooks"):
            imports = TextImports()
        args = dict(collectionId=imports.identity(self.col), profile="Test")
        imports.clear()
        with self.assertRaisesRegex(ValueError, "collection changed"):
            imports.dispatch(mw, "verifyImportCollection", args, None, None)
