import json
import shutil
import sqlite3
from pathlib import Path

import aqt
from qt_workflow import button, visible
from transfer_dialogs import choose_file, prompt


def choose_import(files, name):
    yield button("Import")
    yield choose_file(files / name)


def read_exports(base, files):
    data = json.loads((files / "fixture.json").read_text())
    col = aqt.mw.col
    yield button("Import")
    yield choose_file()
    assert col.note_count() == 0
    yield from choose_import(files, "Astronomy.apkg")
    yield """(()=>{const checkbox=document.querySelector('[role=dialog] #with_scheduling');
      if(!checkbox)return false;
      if(checkbox.getAttribute('aria-checked')!=='true')checkbox.click();
      return true;})()"""
    yield button("Import", prompt)
    yield lambda: col.note_count() == 3
    yield button("Close", prompt)
    assert col.find_notes("tag:moons")
    assert col.db.scalar("select count(*) from revlog") == 1
    yield visible("Astronomy")
    assert not col.find_notes('"Outside this deck"')
    assert (Path(col.media.dir()) / "rings.svg").read_bytes().hex() == data["media"]
    yield from choose_import(files, "Astronomy.apkg")
    yield button("Import", prompt)
    yield visible("Unchanged")
    yield button("Close", prompt)
    assert col.note_count() == 3
    yield from choose_import(files, "Entire.colpkg")
    yield button("Cancel", prompt)
    assert not col.find_notes('"Outside this deck"')
    yield from choose_import(files, "Entire.colpkg")
    yield button("Replace collection", prompt)
    yield lambda: bool(aqt.mw.col and aqt.mw.col.db and aqt.mw.col.note_count() == 4)
    yield visible("Field notebook")
    assert len(aqt.mw.col.find_notes('"Outside this deck"')) == 1
    assert aqt.mw.col.db.all("select id,cid,ease,ivl from revlog") == data["review"]
    print("Verified workspace import, duplicate handling, media, collection replacement and history.", flush=True)


def import_legacy(files):
    yield from choose_import(files, "Legacy.apkg")
    yield button("Import", prompt)
    yield lambda: aqt.mw.col.note_count() == 3
    yield button("Close", prompt)
    assert aqt.mw.col.db.scalar("select count(*) from cards where type != 0") == 0
    assert aqt.mw.col.db.scalar("select count(*) from revlog") == 0
    assert not (Path(aqt.mw.col.media.dir()) / "rings.svg").exists()
    yield from choose_import(files, "Legacy.colpkg")
    yield button("Replace collection", prompt)
    yield visible("Field notebook")
    assert aqt.mw.col.note_count() == 4
    assert aqt.mw.col.db.scalar("select count(*) from revlog") == 1
    assert (Path(aqt.mw.col.media.dir()) / "rings.svg").is_file()
    archive = files / "Legacy deck.zip"
    shutil.copyfile(files / "Legacy.apkg", archive)
    yield from choose_import(files, archive.name)
    yield button("Cancel", prompt)
    database = files / "Vocabulary.db"
    with sqlite3.connect(database) as db:
        db.executescript("""
            CREATE TABLE global_variables (key, value);
            INSERT INTO global_variables VALUES ('version', '3');
            CREATE TABLE facts (_id);
            INSERT INTO facts VALUES (1);
            CREATE TABLE data_for_fact (_fact_id, key, value);
            INSERT INTO data_for_fact VALUES (1, 'f', 'Mnemosyne question'), (1, 'b', 'Vocabulary answer');
            CREATE TABLE cards (_fact_id, fact_view_id, tags, next_rep, last_rep,
                                easiness, acq_reps, ret_reps, lapses);
        """)
    yield from choose_import(files, database.name)
    yield button("Import", prompt)
    yield button("Close", prompt)
    assert len(aqt.mw.col.find_notes('"Mnemosyne question"')) == 1
    print("Verified older-client deck and collection packages in a fresh profile.", flush=True)
