from copy import deepcopy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

from anki.collection import Collection
root = Path(__file__).resolve().parents[2]
sys.path.extend([str(root / "collection/test/oracle"), str(root / "anki-renderer/test/oracle")])
from editor_oracle import layout
from template_layout import preview_layout, save_layout


class LayoutTests(unittest.TestCase):
    def test_preview_save_conflict_history_and_undo(self):
        with TemporaryDirectory() as tmp:
            col = Collection(str(Path(tmp)/"collection.anki2"))
            try:
                model = col.models.by_name("Basic (and reversed card)")
                note = col.new_note(model)
                note.fields = ["north", "south"]
                col.add_note(note, 1)
                ids = list(note.card_ids())
                original = layout(col, model["id"])
                edits = deepcopy(original)
                edits.update(modelId=model["id"], index=1, ordinal=1, noteId=note.id,
                             values=["draft north","draft south"], tags="map", side="question")
                edits["templates"][1]["front"] = "<b>{{Back}} {{Tags}}</b>"
                edits["css"] = ".card{color:navy}"
                face = preview_layout(col, edits)
                self.assertIn("<b>draft south map</b>", face["html"])
                self.assertIn(edits["css"], face["html"])
                self.assertEqual(layout(col,model["id"]), original)
                self.assertEqual(col.get_note(note.id).fields,note.fields)
                broken = deepcopy(edits)
                broken["templates"][1]["front"] = "{{No such field}}"
                with self.assertRaisesRegex(ValueError, "No such field"):
                    save_layout(col,broken)
                self.assertEqual(layout(col,model["id"]), original)
                save_layout(col,edits)
                self.assertEqual(list(col.get_note(note.id).card_ids()),ids)
                self.assertIn("<b>south",col.get_card(ids[1]).question())
                save_layout(col,edits)  # A replay must leave the original undo entry intact.
                with self.assertRaisesRegex(ValueError,"changed"):
                    save_layout(col,{**edits,"css":"stale"})
                col.undo()
                self.assertEqual(layout(col,model["id"])["templates"], original["templates"])
                self.assertEqual(layout(col,model["id"])["css"],original["css"])
            finally:
                col.close()

    def test_cloze_second_deletion_and_unsaved_note(self):
        with TemporaryDirectory() as tmp:
            col = Collection(str(Path(tmp)/"new.anki2"))
            try:
                model=col.models.by_name("Cloze")
                edits={**layout(col,model["id"]),"modelId":model["id"],"index":0,"ordinal":1,
                       "side":"question","values":["{{c1::North}} and {{c2::South}}",""],"tags":"","noteId":0}
                html=preview_layout(col,edits)["html"]
                self.assertIn("North",html)
                self.assertIn('class="cloze"',html)
                self.assertIn("South", preview_layout(col,{**edits,"side":"answer"})["html"])
                sparse = preview_layout(col,{**edits,"ordinal":0,"values":["{{c3::Three}} and {{c5::Five}}",""]})
                self.assertEqual((sparse["deletions"], sparse["ordinal"]), ([3,5],2))
                self.assertEqual(col.note_count(),0)
            finally:
                col.close()
