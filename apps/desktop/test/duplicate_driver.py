import time
import aqt
from qt_workflow import run, button, visible, input_value, fill_field


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    deck = col.decks.id("Astronomy")
    model = col.models.by_name("Basic")
    original = col.new_note(model)
    question = "What causes the phases of the Moon?"
    original.fields = [question, "Our view of the Moon’s sunlit half changes as it orbits Earth."]
    original.tags = ["astronomy"]
    col.add_note(original, deck)
    window.resize(1240, 800)
    yield "window.dispatchEvent(new Event('orbit:refresh')); true"
    yield button("Astronomy")
    menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&", "") == "Workspace")
    next(a for a in menu.actions() if a.text() == "Add Note…").trigger()
    yield input_value('.note-form [data-slot=select-trigger][aria-label="Note type"]', str(model["id"]))
    yield fill_field(0, question)
    yield fill_field(1, "The viewing angle changes.")
    yield visible("1 matching note")
    yield "document.querySelector('.duplicate-notice button[aria-expanded]').click(); true"
    yield visible(original.fields[1])
    yield "document.querySelector('.duplicate-notice')?.open && document.querySelector('#note-field-1').innerText==='The viewing angle changes.'"
    window.grab().save(str(base/"editor-duplicates-wide.png"))
    window.resize(320, 680)
    yield """(()=>{const e=document.querySelector('.duplicate-record'); const body=document.querySelector('.note-form-body'); body.scrollTop=0;
      const front=document.querySelector('#note-field-0').getBoundingClientRect();
      const bounds=body.getBoundingClientRect();
      return innerWidth<=320 && e?.scrollWidth===e?.clientWidth && front.top>=bounds.top && e.getBoundingClientRect().bottom<=bounds.bottom && document.querySelector('.note-footer').getBoundingClientRect().bottom<=innerHeight})()"""
    painted = time.monotonic() + 0.35
    yield lambda: time.monotonic() >= painted
    window.grab().save(str(base/"editor-duplicates-compact.png"))
    yield button("Add note", "document.querySelector('.note-footer')")
    yield "!document.querySelector('[data-slot=dialog-content].note-editor')"
    assert col.note_count() == 2
    assert col.get_note(original.id).fields == original.fields
    print("Verified first-field matches, read-only comparison, compact footer and intentional duplicate creation.", flush=True)


run(exercise)
