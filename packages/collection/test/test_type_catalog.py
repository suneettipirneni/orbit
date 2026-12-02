from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from type_catalog import catalog_sample_faces, clone_type


class CatalogTests(unittest.TestCase):
    def test_copy_and_preview_reversed_type_without_duplicate_notes(self):
        with TemporaryDirectory() as folder:
            col = Collection(str(Path(folder) / "collection.anki2"))
            try:
                model = col.models.by_name("Basic (and reversed card)")
                note = col.new_note(model)
                note.fields = ["Planet with rings", "Saturn"]
                col.add_note(note, 1)
                faces = catalog_sample_faces(col, note.card_ids())
                self.assertEqual([(t["front"], t["back"]) for t in faces],
                                 [("Planet with rings", "Saturn"), ("Saturn", "Planet with rings")])
                args = {"modelId": model["id"], "name": "Astronomy"}
                new_id = clone_type(col, args).id
                with self.assertRaisesRegex(ValueError, "already"):
                    clone_type(col, args)
                self.assertEqual(col.models.get(new_id)["css"], model["css"])
                self.assertEqual(col.models.get(new_id)["tmpls"][1]["qfmt"], model["tmpls"][1]["qfmt"])
                col.undo()
                self.assertFalse(col.models.get(new_id))
                self.assertEqual(len(col.get_note(note.id).cards()), 2)
            finally:
                col.close()
