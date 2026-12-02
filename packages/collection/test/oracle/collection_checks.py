"""Collection maintenance against the open Anki profile."""

import hashlib
from pathlib import Path
from stat import S_ISREG
from time import time


def unused_file(folder, name):
    if Path(name).name != name:
        return None
    try:
        stat = (folder / name).lstat()
    except FileNotFoundError:
        return None
    if not S_ISREG(stat.st_mode):
        return None
    signature = (folder, name, stat.st_dev, stat.st_ino, stat.st_ctime_ns, stat.st_size)
    return {
        "name": name,
        "size": stat.st_size,
        "id": hashlib.sha256(repr(signature).encode()).hexdigest(),
    }


def media_report(col, check):
    folder = Path(col.media.dir())
    unused = [row for name in check.unused if (row := unused_file(folder, name))]
    return {
        "checked": int(time() * 1000),
        "missing": sorted(check.missing),
        "missingNotes": list(check.missing_media_notes),
        "unused": sorted(unused, key=lambda row: row["name"]),
        "haveTrash": check.have_trash,
        "report": check.report,
    }


def trash_unused(col, ids):
    report = media_report(col, col.media.check())
    wanted = set(ids)
    files = [f["name"] for f in report["unused"] if f["id"] in wanted]
    if not wanted or len(files) != len(wanted):
        raise ValueError("The selected files changed or are now in use. Run the media check again.")
    col.media.trash_files(files)


def repair_database(col, folder):
    col.create_backup(backup_folder=str(folder), force=True, wait_for_completion=True)
    # The engine reports completed repairs and raises if it cannot complete the check.
    repairs = list(col._backend.check_database())
    return {
        "checked": int(time() * 1000),
        "repairs": repairs,
        "summary": col.tr.database_check_rebuilt(),
    }
