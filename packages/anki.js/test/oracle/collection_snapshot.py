"""Let Orbit read committed WAL snapshots while Anki owns the writable connection."""


def allow_snapshot_readers(col):
    # A WAL opened in exclusive mode has no shared WAL index. Switching modes
    # requires leaving WAL once, while opening the collection, before any edit.
    if col.db.scalar("select * from pragma_locking_mode") == "normal":
        return
    col.db.scalar("pragma journal_mode=delete")
    col.db.scalar("pragma locking_mode=normal")
    if col.db.scalar("pragma journal_mode=wal") != "wal":
        raise RuntimeError("Could not enable collection snapshots.")
    col.db.scalar("select ver from col")
