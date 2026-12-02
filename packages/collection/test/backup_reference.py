"""Read test archives independently of Orbit using Anki's package reader."""
from contextlib import closing
from pathlib import Path
import tempfile

from anki._backend import RustBackend
from anki.collection import Collection
from profile_backups import counts


def archive_counts(path):
    with tempfile.TemporaryDirectory(dir=path.parent) as directory:
        base = Path(directory)
        database = base / "collection.anki2"
        RustBackend().import_collection_package(
            col_path=str(database), backup_path=str(path),
            media_folder=str(base / "collection.media"), media_db=str(base / "collection.media.db2"))
        with closing(Collection(str(database))) as col:
            return counts(col)
