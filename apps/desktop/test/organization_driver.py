import aqt
from anki.scheduler_pb2 import CardAnswer
from qt_workflow import run, button, visible, input_value


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    courses = col.decks.id("Courses")
    stars = col.decks.id("Astronomy::Stars")
    source = col.decks.id("Astronomy")
    for path in ("Astronomy::Orbits","Astronomy::Orbits::Planets","Biology::Botany","Japanese","Music theory"):
        col.decks.id(path)
    note = col.new_note(col.models.by_name("Basic"))
    note.fields = ["Which star is closest to Earth?", "The Sun"]
    col.add_note(note,stars)
    cid = note.card_ids()[0]
    col._backend.grade_now(card_ids=[cid],rating=CardAnswer.EASY)
    col.set_config("orbitPinnedDecks",[source])
    before = col.db.first("select did,ivl,reps,due from cards where id=?",cid)
    yield "window.dispatchEvent(new Event('orbit:refresh'))"
    window.resize(1280,780)
    yield visible("Astronomy")
    yield f"(()=>{{const b=document.getElementById('deck-{source}');b?.click();return !!b}})()"
    yield visible("Organize deck")
    menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","") == "Workspace")
    action = next(a for a in menu.actions() if a.text() == "Organize Selected Deck…")
    menu.aboutToShow.emit()
    yield lambda: action.isEnabled()
    action.trigger()
    yield "document.querySelector('#organize-deck input')?.value==='Astronomy'"
    yield input_value("#organize-deck input","Observational astronomy")
    yield input_value("#organize-deck [data-slot=select-trigger]",str(courses))
    yield visible("Courses / Observational astronomy")
    yield """(()=>{const table=document.querySelector('.queue table');
        const row=table?.tBodies[0]?.rows[0], path=table?.querySelector('th.deck-path');
        return row && row.getBoundingClientRect().height===27 && path?.getBoundingClientRect().width>0})()"""
    window.grab().save(str(base/"organize-deck-wide.png"))
    yield button("Cancel")
    assert col.decks.name(source) == "Astronomy"
    yield button("Organize deck")
    yield input_value("#organize-deck input","Observational astronomy")
    yield input_value("#organize-deck [data-slot=select-trigger]",str(courses))
    window.resize(320,640)
    yield """(()=>{const drawer=document.querySelector('.detail-drawer');
        const save=drawer?.querySelector('button[type=submit]')?.getBoundingClientRect();
        return save && save.left>=0 && save.right<=innerWidth && save.bottom<=innerHeight &&
            drawer.querySelector('input')?.value==='Observational astronomy'})()"""
    window.grab().save(str(base/"organize-deck-compact.png"))
    yield button("Save changes")
    yield visible("Saved Courses::Observational astronomy.")
    yield "!document.querySelector('.detail-drawer')"
    assert col.decks.id_for_name("Courses::Observational astronomy::Stars") == stars
    assert col.get_config("orbitPinnedDecks") == [source]
    assert col.db.first("select did,ivl,reps,due from cards where id=?",cid) == before
    yield button("Undo")
    yield visible("Deck change undone.")
    assert col.decks.id_for_name("Astronomy::Stars") == stars
    print("Verified native deck organization, stable branch IDs, compact save, cancellation and undo.",flush=True)

run(exercise)
