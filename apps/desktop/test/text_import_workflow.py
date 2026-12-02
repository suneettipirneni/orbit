"""Exercise the Orbit text preview across fresh imports, remapping and duplicate policies."""
import json

import aqt
from qt_workflow import button, visible, choose_option
from transfer_dialogs import choose_file


def select(label, value):
    trigger = f"""[...document.querySelectorAll('.text-import [data-slot=select-trigger]')].find(el=>
        el.getAttribute('aria-label')==={json.dumps(label)} ||
        [...(el.labels || [])].some(label=>label.textContent.trim()==={json.dumps(label)}))"""
    return choose_option(trigger, value)


def open_text(path):
    yield button("Import")
    yield choose_file(path)
    yield visible("Import text file")
    yield visible(path.name)


def submit():
    yield button("Import notes")
    yield visible("Import complete")


def import_text(window, base, files):
    col = aqt.mw.col
    menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&", "") == "Workspace")
    next(a for a in menu.actions() if a.text() == "Import…").trigger()
    yield choose_file(files / "Notes.txt")
    yield visible("Import text file")
    yield visible("From column 2")
    yield visible("Titan")
    yield button("Raw")
    yield visible("Column 6")
    yield button("Mapped")
    yield from submit()
    assert col.note_count() == 3
    assert col.find_notes("tag:moons")
    assert len(col.find_cards("deck:Astronomy::Moon")) == 1
    note = col.get_note(col.find_notes('"Which planet has prominent rings?"')[0])
    assert '<img src="rings.svg">' in note.fields[1]
    assert not (files / "rings.svg").exists()
    yield button("Done")

    path = files / "observations.csv"
    path.write_text('Saturn;"Which planet has rings?";giants\n'
                    'Mars;"Which planet is called the red planet?";planets\n'
                    'Jupiter;"Largest planet; by volume";giants\n'
                    'Earth;"Our home\nplanet";planets\n', encoding="utf-8")
    yield from open_text(path)
    yield select("Separator", 4)
    yield "document.querySelector('.import-settings [data-slot=select-trigger]').dataset.value==='4' && !document.querySelector('.text-import fieldset').disabled"
    yield select("Separator", 2)
    yield select("Front source column", 2)
    yield select("Back source column", 1)
    yield select("Tags source column", 3)
    yield visible("Largest planet; by volume")
    window.grab().save(str(base / "text-import-wide.png"))
    window.resize(390, 740)
    yield """innerWidth<=390 && document.documentElement.scrollWidth<=innerWidth &&
        document.querySelector('.text-import footer').getBoundingClientRect().bottom <= innerHeight"""
    window.grab().save(str(base / "text-import-compact.png"))
    window.resize(320, 600)
    yield """innerWidth<=320 && document.documentElement.scrollWidth<=innerWidth &&
        document.querySelector('.text-import footer').getBoundingClientRect().bottom <= innerHeight"""
    window.resize(1240, 800)
    # A rewrite after preview must not substitute unreviewed rows in the import.
    path.write_text("Unexpected;replacement;tag", encoding="utf-8")
    yield from submit()
    assert col.note_count() == 7
    saturn = col.get_note(col.find_notes('"Which planet has rings?"')[0])
    assert saturn.fields == ["Which planet has rings?", "Saturn"]
    assert "giants" in saturn.tags
    assert not col.find_notes("Unexpected")
    yield button("Done")

    path.write_text("Which planet has rings?;Revised Saturn;updated", encoding="utf-8")
    yield from open_text(path)
    yield select("Existing notes", 1)
    yield from submit()
    assert col.note_count() == 7 and col.get_note(saturn.id).fields[1] == "Saturn"
    yield button("Done")
    yield from open_text(path)
    yield select("Existing notes", 0)
    yield from submit()
    assert col.note_count() == 7 and col.get_note(saturn.id).fields[1] == "Revised Saturn"
    yield button("Done")
    yield from open_text(path)
    yield select("Existing notes", 2)
    yield from submit()
    assert col.note_count() == 8
    yield button("Done")
    yield from open_text(path)
    yield button("Cancel", "document.querySelector('.text-import')")
    yield visible("Study queue")
    assert col.note_count() == 8
    path.write_text("#separator:tab\n#notetype column:1\n"
                    "Basic\tBrightest planet in the night sky?\tVenus\n"
                    + "".join(f"Unknown type\tUnmapped sample {i}\tAnswer\n" for i in range(1, 24)) +
                    "Basic\t\tBlank front\n", encoding="utf-8")
    yield from open_text(path)
    yield from submit()
    yield visible("Missing note type")
    yield visible("Empty first field")
    yield """(()=>{const row=[...document.querySelectorAll('.import-result button[aria-expanded]')].find(r=>r.textContent.includes('Missing note type')); if(row)row.click();return !!row})()"""
    yield visible("Unmapped sample 1")
    yield button("Next Missing note type results")
    yield visible("Unmapped sample 23")
    yield button("Previous Missing note type results")
    yield visible("Unmapped sample 20")
    assert col.note_count() == 9
    window.grab().save(str(base / "text-import-results.png"))
    yield button("Done")
    print("Verified mapped and per-row note types, delimiter changes, immutable preview, duplicate policies and compact import.", flush=True)
