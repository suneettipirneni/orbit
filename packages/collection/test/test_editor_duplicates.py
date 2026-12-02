import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from inspector_oracle import editor_duplicates


class EditorDuplicates(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.col = Collection(str(Path(directory.name) / "collection.anki2"))
        self.addCleanup(self.col.close)
        self.model = self.col.models.by_name("Basic")

    def add(self, first, answer, deck, model=None):
        note = self.col.new_note(model or self.model)
        note.fields = [first, answer]
        note.tags = ["astronomy"]
        self.col.add_note(note, deck)
        return note

    def matches(self, first, **kwargs):
        return editor_duplicates(self.col, {"firstField": first, "modelId": self.model["id"], "index": 0, **kwargs})

    def test_first_field_in_all_decks_excludes_other_models_self_and_sibling_cards(self):
        front = 'What is "星" &amp; why?'
        a = self.add("<b>" + front + "</b>", "One", 1)
        b = self.add(front, "<i>Two</i>", self.col.decks.id("Astronomy"))
        reverse = self.col.models.by_name("Basic (and reversed card)")
        self.add(front, "Reversed", 1, reverse)
        result = self.matches(front, index=100)
        self.assertEqual((result["index"], result["total"], result["match"]["id"]), (1, 2, b.id))
        self.assertEqual(result["match"]["fields"][1], {"name": "Back", "value": "Two"})
        self.assertEqual(result["match"]["decks"], ["Astronomy"])
        self.assertEqual(result["match"]["tags"], ["astronomy"])
        self.assertEqual(self.matches(front, noteId=b.id)["match"]["id"], a.id)
        self.assertEqual(self.matches(front, modelId=reverse["id"])["total"], 1)
        self.assertEqual(self.matches("One"), {"index": 0, "total": 0, "match": None})
        self.assertEqual(self.matches("<br>")["total"], 0)

    def test_media_filenames_are_significant_and_edit_excludes_itself(self):
        a = self.add('<img src="moon.png">', "Moon", 1)
        self.add('<img src="sun.png">', "Sun", 1)
        self.assertEqual(self.matches('<img src="moon.png">')["match"]["id"], a.id)
        self.assertEqual(self.matches('<img src="moon.png">', noteId=a.id)["total"], 0)
