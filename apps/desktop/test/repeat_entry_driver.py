import aqt
from qt_workflow import run, button, visible, input_value, fill_field

FORM = "document.querySelector('.note-form')"


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    did = col.decks.id("Astronomy")
    model = col.models.by_name("Basic")
    window.resize(1240, 800)
    yield "window.dispatchEvent(new Event('orbit:refresh')); true"
    yield button("Astronomy")
    menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&", "") == "Workspace")
    next(a for a in menu.actions() if a.text() == "Add Note…").trigger()
    yield input_value('.note-form [data-slot=select-trigger][aria-label="Note type"]', str(model["id"]))
    yield fill_field(0, "Where does this observing log begin?")
    yield fill_field(1, "Observing guide, chapter 2")
    yield input_value('#note-tags-input', "astronomy")
    yield "document.querySelector('#note-tags-input').focus();document.querySelector('.entry-continue input').focus();true"
    yield button("Keep Back for next note", FORM)
    yield "document.querySelector('[aria-label=\"Keep Back for next note\"]')?.getAttribute('aria-pressed')==='true'"
    yield "document.querySelector('.entry-continue input').click();true"
    yield button("Add note", FORM)
    yield visible("1 note added")
    yield "document.activeElement?.id==='note-field-0' && !document.querySelector('#note-field-0').innerText && document.querySelector('#note-field-1').innerText==='Observing guide, chapter 2'"
    assert col.note_count() == 1 and col.models.get(model["id"])["flds"][1]["sticky"]
    window.grab().save(str(base/"editor-repeat-wide.png"))
    window.resize(320, 680)
    yield """(()=>{const footer=document.querySelector('.note-footer');
      const action=footer.querySelector('button[type=submit]').getBoundingClientRect();
      const close=footer.querySelector('button[data-dismiss]').getBoundingClientRect();
      return innerWidth<=320 && footer.scrollWidth===footer.clientWidth && action.bottom<=innerHeight && close.top===action.top})()"""
    window.grab().save(str(base/"editor-repeat-compact.png"))
    yield fill_field(0, "Where is the next viewing site?")
    yield button("Add note", FORM)
    yield visible("2 notes added")
    yield button("Close", FORM)
    yield "!document.querySelector('.note-editor')"
    ids = col.find_notes("deck:Astronomy tag:astronomy")
    assert len(ids) == 2 and all(col.get_note(nid).fields[1] == "Observing guide, chapter 2" for nid in ids)
    assert all(col.get_note(nid).cards()[0].did == did for nid in ids)
    print("Verified repeated native entry, pinned content, distinct notes, tags, focus and compact footer.", flush=True)


run(exercise)
