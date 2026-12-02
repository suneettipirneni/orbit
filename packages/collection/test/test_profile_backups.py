from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest

from anki.collection import Collection
sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from profile_backups import backup_summary, save_backup_settings
from backup_reference import archive_counts


class ProfileBackups(unittest.TestCase):
    def test_edit_backup_settings_without_overwriting_concurrent_preferences(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            database = str(folder / "collection.anki2")
            with closing(Collection(database)) as col:
                initial = backup_summary(col)["retention"]
                prefs = col.get_preferences()
                prefs.backups.weekly = 77
                prefs.editing.default_search_text = "deck:Personal"
                col.set_preferences(prefs)
                changed = {**initial, "daily": 43, "minimumMinutes": 123}
                save_backup_settings(col, initial, changed)
                save_backup_settings(col, initial, changed)
                with self.assertRaisesRegex(ValueError, "changed"):
                    save_backup_settings(col, initial, {**initial, "daily": 44})
                for key, value in (("daily", -1), ("monthly", 10000), ("minimumMinutes", 4),
                                   ("weekly", 0.5), ("daily", True)):
                    with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                        save_backup_settings(col, changed, {**changed, key: value})
            with closing(Collection(database)) as col:
                self.assertEqual(backup_summary(col)["retention"], {**changed, "weekly": 77})
                self.assertEqual(col.get_preferences().editing.default_search_text, "deck:Personal")

    def test_manual_backup_is_an_unchanged_snapshot(self):
        with TemporaryDirectory() as directory:
            base = Path(directory)
            folder = base / "backups"
            folder.mkdir()
            db = base / "collection.anki2"
            with closing(Collection(str(db))) as col:
                note = col.new_note(col.models.by_name("Basic"))
                note.fields = ["Example", "Original"]
                col.add_note(note, 1)
                self.assertTrue(col.create_backup(backup_folder=str(folder), force=True,wait_for_completion=True))
                self.assertFalse(col.create_backup(backup_folder=str(folder), force=True,wait_for_completion=True))
                archive, = folder.glob("*.colpkg")
                col.remove_notes([note.id])
                self.assertEqual(archive_counts(archive), dict(notes=1, cards=1, reviews=0, decks=1))
                self.assertEqual(backup_summary(col)["current"]["cards"], 0)

    def test_media_in_manual_export(self):
        with TemporaryDirectory() as directory:
            base = Path(directory)
            col = Collection(str(base / "collection.anki2"))
            try:
                col.media.write_data("sample.txt",b"media contents")
                archive = base/"with-media.colpkg"
                col.export_collection_package(str(archive),include_media=True,legacy=False)
            finally:
                col.reopen()
                col.close()
            self.assertEqual(archive_counts(archive)["cards"], 0)
