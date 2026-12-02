from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest

from anki.collection import Collection
from anki.lang import set_lang
sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
from empty_card_cleanup import preview
from collection_checks import media_report, repair_database, trash_unused


def note(col, front, back):
    n=col.new_note(col.models.by_name("Basic"))
    n.fields=[front,back]
    col.add_note(n,1)
    return n


class MaintenanceTests(unittest.TestCase):
    def setUp(self):
        set_lang("en_US")
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base=Path(tmp.name)
        self.col=Collection(str(self.base/"collection.anki2"))
        self.addCleanup(self.col.close)

    def test_media_trash_rechecks_references_and_identity(self):
        col=self.col
        note(col,"Sound", "[sound:missing.mp3]")
        col.media.write_data("spare.png",b"original")
        report=media_report(col,col.media.check())
        self.assertEqual(report["missing"],["missing.mp3"])
        row,=report["unused"]
        path=Path(col.media.dir())/"spare.png"
        path.write_bytes(b"replacement")
        with self.assertRaisesRegex(ValueError,"changed"):
            trash_unused(col,[row["id"]])
        row,=media_report(col,col.media.check())["unused"]
        n=note(col,"Photo",'<img src="spare.png">')
        with self.assertRaisesRegex(ValueError,"now in use"):
            trash_unused(col,[row["id"]])
        col.remove_notes([n.id])
        with self.assertRaisesRegex(ValueError,"changed"):
            trash_unused(col,[row["id"],"invalid"])
        self.assertTrue(path.exists())
        trash_unused(col,[row["id"]])
        self.assertFalse(path.exists())
        self.assertTrue(col.media.check().have_trash)
        col.media.restore_trash()
        self.assertEqual(path.read_bytes(),b"replacement")

    def test_empty_card_and_integrity_repair(self):
        col=self.col
        a=note(col,"Same","First")
        blank=note(col,"Erase me","Unchanged")
        blank.fields[0]=""
        col.update_note(blank)
        self.assertEqual(preview(col)["rows"][0]["cards"],list(blank.card_ids()))
        orphan=note(col,"Orphan","Disposable fixture")
        cid=orphan.card_ids()[0]
        col.db.execute("delete from notes where id=?",orphan.id)
        folder=self.base/"backups"
        folder.mkdir()
        self.assertTrue(repair_database(col,folder)["repairs"])
        self.assertIsNone(col.db.scalar("select id from cards where id=?",cid))
        self.assertEqual(col.get_note(a.id).fields,["Same","First"])
        self.assertTrue(list(folder.glob("*.colpkg")))
        self.assertEqual(repair_database(col,folder)["repairs"],[])
