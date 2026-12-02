import json
from zipfile import ZipFile

import aqt
from qt_workflow import button, visible, input_value
from transfer_dialogs import answer, choose_file
from astronomy_fixture import add_note, seed


def change_scope(deck):
    return input_value(".export-scope [data-slot=select-trigger]", deck)


def option(label):
    return f"""(()=>{{
      const input=[...document.querySelectorAll('.export-options label')].find(l=>l.textContent.trim()==={json.dumps(label)})?.querySelector('input');
      input?.click();return !!input;
    }})()"""


def export_file(files, fmt, name, deck=None, options=(), capture=None):
    yield button("Export")
    yield input_value(".export-format [data-slot=select-trigger]", fmt)
    if deck:
        yield change_scope(deck)
    for label in options:
        yield option(label)
    if capture:
        window, base = capture
        yield visible("3 cards · Includes subdecks")
        window.grab().save(str(base / "export-wide.png"))
        window.resize(390, 740)
        yield "innerWidth<=390 && document.querySelector('[data-slot=dialog-content]').scrollWidth<=document.querySelector('[data-slot=dialog-content]').clientWidth"
        window.grab().save(str(base / "export-compact.png"))
        window.resize(320, 460)
        yield """innerWidth <= 320 && document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector('.export-dialog').scrollWidth <= document.querySelector('.export-dialog').clientWidth &&
          document.querySelector('.export-dialog [data-slot=dialog-footer]').getBoundingClientRect().bottom <= innerHeight"""
        window.resize(1240, 800)
    yield button("Save as…")
    yield choose_file(files / name)
    yield visible("Export complete")
    yield visible(name)
    yield button("Done")
    assert (files / name).is_file()


def write_exports(window, base, files):
    data = seed()
    col = aqt.mw.col
    child = col.decks.add_normal_deck_with_name("Astronomy::Moon").id
    note = add_note("Name the largest moon of Saturn", "Titan", child)
    note.tags = ["space", "moons"]
    col.update_note(note)
    elsewhere = col.decks.add_normal_deck_with_name("Field notebook").id
    add_note("Outside this deck", "Must appear only in a complete collection", elsewhere)
    (files / "fixture.json").write_text(json.dumps(data))
    window.centralWidget().page().runJavaScript("window.dispatchEvent(new Event('orbit:refresh'))")
    yield visible("Astronomy")
    menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","") == "Workspace")
    next(a for a in menu.actions() if a.text() == "Export…").trigger()
    yield button("Save as…")
    yield choose_file()
    yield button("Save as…")
    yield choose_file(base / "blocked.apkg")
    yield visible("Save the export outside the profile directory")
    assert not (base / "blocked.apkg").exists()
    existing = files / "existing.apkg"
    existing.write_bytes(b"Original content")
    yield button("Save as…")
    yield choose_file(existing)
    yield answer(False)
    assert existing.read_bytes() == b"Original content"
    existing.unlink()
    yield button("Save as…")
    yield choose_file(files / "collection.apkg")
    yield visible("Anki reserves this filename")
    yield button("Cancel", "document.querySelector('.export-dialog')")
    assert not list(files.glob("*.apkg"))
    did = data["deck"]
    yield from export_file(files, "apkg", "Astronomy.apkg", did, ["Review history and scheduling"], (window, base))
    yield from export_file(files, "apkg", "Legacy.apkg", did, ["Support older Anki versions", "Images, audio and video"])
    yield from export_file(files, "notes", "Notes.txt", did)
    yield from export_file(files, "cards", "Cards.txt", did)
    yield from export_file(files, "colpkg", "Entire.colpkg")
    yield from export_file(files, "colpkg", "Legacy.colpkg", options=["Support older Anki versions"])
    with ZipFile(files / "Legacy.apkg") as archive:
        assert "collection.anki2" in archive.namelist() and "collection.anki21b" not in archive.namelist(), archive.namelist()
    assert "Outside this deck" not in (files / "Notes.txt").read_text()
    assert "Titan" in (files / "Cards.txt").read_text()
    assert col.db.scalar("select count(*) from notes") == 4
    yield button("Card browser")
    yield """(()=>{const cell=document.querySelector('[role="checkbox"][aria-label="Select Which planet has prominent rings?"]');cell?.click();return !!cell})()"""
    yield button("Export selection")
    yield visible("1 selected card")
    assert col.db.scalar("select count(*) from notes") == 4
    yield """(()=>{const dialog=document.querySelector('.export-dialog');if(!dialog || dialog.querySelector('[value="colpkg"]'))return false; dialog.querySelector('input[value="cards"]').click();return true})()"""
    yield button("Save as…")
    yield choose_file(files / "Checked cards.txt")
    yield visible("Export complete")
    yield button("Done")
    text = (files / "Checked cards.txt").read_text()
    assert "Which planet has prominent rings?" in text and "Outside this deck" not in text and "Titan" not in text
    print("Verified native save cancellation, scoped packages, tab-separated export, and collection reopening.", flush=True)
