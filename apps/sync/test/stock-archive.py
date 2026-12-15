"""Use the unmodified Anki wheel as an independent importer and reader."""
import json
from pathlib import Path
import sys

from anki._backend import RustBackend
from anki.collection import Collection


def verify(path: Path, expected: dict) -> None:
    folder = path.with_suffix(".restored")
    folder.mkdir()
    database = str(folder / "collection.anki2")
    RustBackend().import_collection_package(
        backup_path=str(path),
        col_path=database,
        media_folder=str(folder / "collection.media"),
        media_db=str(folder / "collection.media.db2"),
    )
    # Opening a legacy archive upgrades its schema. Close and reopen so
    # the second read also covers the persisted result of that upgrade.
    for first in (True, False):
        col = Collection(database)
        try:
            assert col.db.scalar("SELECT ver FROM col") == 18
            assert not col.db.scalar("SELECT 1 FROM sqlite_schema WHERE name GLOB 'orbit_*'")
            for sql, rows in expected.items():
                actual = [list(row) for row in col.db.all(sql)]
                assert rows == actual, (path.name, sql, rows, actual)
            assert col.sched.get_queued_cards(fetch_limit=1).cards
            if first:
                result, ok = col.fix_integrity()
                assert ok, result
        finally:
            col.close()


if __name__ == "__main__":
    expected = json.load(sys.stdin)
    for archive in sys.argv[1:]:
        verify(Path(archive), expected)
