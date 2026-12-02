import sys
import tempfile
import unittest
from pathlib import Path

from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from saved_searches import change_saved_search, saved_searches


class SavedSearches(unittest.TestCase):
    def test_native_config_grouping_conflicts_and_undo(self):
        with tempfile.TemporaryDirectory() as folder:
            path = str(Path(folder) / "collection.anki2")
            col = Collection(path)
            try:
                col.set_config("savedFilters", {"Already in Anki": '"deck:Default"'})
                save = {"action": "save", "name": " My planets ", "query": "tag:stars OR tag:planets", "scope": "new"}
                change_saved_search(col, save)
                original = next(item for item in saved_searches(col) if item["name"] == "My planets")
                self.assertEqual(original["query"], "(tag:stars OR tag:planets) is:new")
                renamed = {**save, "original": original, "name": "夜空", "scope": "all"}
                with self.assertRaisesRegex(ValueError, "already uses"):
                    change_saved_search(col, {**renamed, "name": "Already in Anki"})
                with self.assertRaises(Exception):
                    change_saved_search(col, {**renamed, "query": "("})
                change_saved_search(col, renamed)
                with self.assertRaisesRegex(ValueError, "changed"):
                    change_saved_search(col, {"action": "delete", "original": original})
                self.assertEqual(col.get_config("savedFilters")["Already in Anki"], '"deck:Default"')
            finally:
                col.close()
            col = Collection(path)
            try:
                searches = saved_searches(col)
                self.assertEqual([item["name"] for item in searches], ["Already in Anki", "夜空"])
                change_saved_search(col, {"action":"delete","original":searches[1]})
                self.assertEqual(saved_searches(col), searches[:1])
                col.undo()
                self.assertEqual(saved_searches(col), searches)
            finally:
                col.close()
