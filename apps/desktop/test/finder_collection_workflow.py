"""Exercise the collection-replacement prompt for an OS-delivered file."""
from pathlib import Path
import aqt
from qt_workflow import button


def import_collection(files):
    mw = aqt.mw
    original = mw.col
    original.decks.add_normal_deck_with_name("Keep on cancel")
    prompt = "document.querySelector('[data-slot=dialog-content]')"
    print("ORBIT_EVENT openFixture", flush=True)
    yield button("Cancel", prompt)
    yield "!document.querySelector('[data-slot=dialog-content]')"
    assert mw.col is original and mw.col.decks.by_name("Keep on cancel")
    print("ORBIT_EVENT openFixture", flush=True)
    yield button("Replace collection", prompt)
    yield lambda: mw.col and mw.col.note_count() == 4
    assert not mw.col.decks.by_name("Keep on cancel")
    assert mw.col.db.scalar("select count(*) from revlog") == 1
    assert (Path(mw.col.media.dir()) / "rings.svg").is_file()
    assert list(Path(mw.pm.backupFolder()).glob("*.colpkg"))
    print("Verified cancellation, pre-replacement backup and collection import from an OS-delivered package.", flush=True)
