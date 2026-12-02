from pathlib import Path
import json
import aqt
from qt_workflow import run, button, visible, input_value, paste_source as set_input

DIALOG = "document.querySelector('.layout-dialog')"
FRONT = """<article class="lesson">
  <small>{{Tags}}</small>
  <h2>{{Front}}</h2>
  {{#Diagram}}
    <figure>{{Diagram}}</figure>
  {{/Diagram}}
</article>"""
CSS = """.card { font: 16px -apple-system, sans-serif; color: #20252a; text-align: left; }
.lesson { margin: 18px 8px; }
.lesson small { color: #0077b9; font-weight: 600; }
.lesson h2 { font-size: 24px; line-height: 1.2; margin: 12px 0 20px; }
.lesson figure { margin: 0; }
.lesson img { width: 100%; border-radius: 6px; }"""


def in_frame(window, expression):
    ready = False
    def poll():
        nonlocal ready
        if ready:
            return True
        frames=window.centralWidget().page().mainFrame().children()
        frame = next((frame for frame in frames if frame.htmlName() == "Template preview"), None)
        if frame:
            def receive(value):
                nonlocal ready
                ready=bool(value)
            frame.runJavaScript(expression, receive)
        return False
    return poll


def seed(col):
    deck=col.decks.add_normal_deck_with_name("Astronomy").id
    model=col.models.by_name("Basic (and reversed card)")
    field=col.models.new_field("Diagram")
    col.models.add_field(model,field)
    model["tmpls"][0]["qfmt"]=FRONT
    model["css"]=CSS
    col.models.update_dict(model)
    model=col.models.get(model["id"])
    name=col.media.add_file(str(Path(__file__).parent/"fixtures"/"lunar-phases.png"))
    note=col.new_note(model)
    note.fields=["Which lunar phase follows the first quarter?", "Waxing gibbous.", f'<img src="{name}">']
    note.tags=["Astronomy"]
    col.add_note(note,deck)
    return note


def exercise(window,base):
    yield visible("Study queue")
    window.resize(1280,800)
    col=aqt.mw.col
    note=seed(col)
    yield button("Card browser")
    yield button("Edit note")
    yield visible("Fields & templates")
    yield """(()=>{const el=document.getElementById('note-field-1');if(!el)return false;el.textContent='Waxing gibbous, then full moon.';el.dispatchEvent(new InputEvent('input',{bubbles:true}));return true})()"""
    yield button("Fields & templates")
    yield button("Edit templates…")
    yield visible("Card template editor")
    yield input_value('[data-slot=select-trigger][aria-label="Card type"]', "0")
    yield in_frame(window, "document.querySelector('.lesson img')?.naturalWidth>0")
    window.grab().save(str(base/"template-editor-wide.png"))
    yield button("Back template",DIALOG)
    yield in_frame(window,"document.body.innerText.includes('then full moon')")
    yield set_input('.template-source','{{FrontSide}}<hr id="answer"><b>{{Back}}</b>')
    yield button("Styling",DIALOG)
    yield set_input('.template-source',CSS+'\n.lesson h2 { color: #0d607b; }')
    yield button("Front template",DIALOG)
    yield in_frame(window, "getComputedStyle(document.querySelector('.lesson h2')).color==='rgb(13, 96, 123)'")
    window.resize(390,740)
    yield "innerWidth<=390 && document.querySelector('.layout-dialog').scrollWidth<=document.querySelector('.layout-dialog').clientWidth"
    yield input_value('[data-slot=select-trigger][aria-label="Device width"]', "600")
    yield in_frame(window,"window.innerWidth>=598 && window.innerWidth<=600")
    yield input_value('[data-slot=select-trigger][aria-label="Device width"]', "400")
    yield in_frame(window,"window.innerWidth>=398 && window.innerWidth<=400")
    window.grab().save(str(base/"template-editor-compact.png"))
    window.resize(320,620)
    yield "innerWidth<=320 && document.querySelector('.layout-dialog').scrollWidth<=document.querySelector('.layout-dialog').clientWidth"
    yield button("Cancel",DIALOG)
    yield button("Keep editing",DIALOG)
    yield "window.dispatchEvent(new Event('orbit:study'))"
    yield "!document.querySelector('.layout-dialog') && !!document.querySelector('.note-dialog,.note-form')"
    assert '#0d607b' in col.models.get(note.mid)["css"]
    assert '<b>{{Back}}</b>' in col.models.get(note.mid)["tmpls"][0]["afmt"]
    assert col.get_note(note.id).fields[1]=="Waxing gibbous."
    yield button("Edit templates…")
    yield "!!document.querySelector('.template-source')"
    yield """(()=>{const el=document.querySelector('.template-source');el.focus();const selection=window.getSelection(); selection.collapse(el.firstElementChild,0); document.dispatchEvent(new Event('selectionchange'));return true})()"""
    yield input_value('[data-slot=select-trigger][aria-label="Insert field"]', "Diagram")
    yield "document.querySelector('.template-source').querySelector('p:first-child .anki-source-token')?.getAttribute('aria-label')==='{{Diagram}}'"
    yield button("Cancel",DIALOG)
    yield button("Discard changes",DIALOG)
    yield "!document.querySelector('.layout-dialog')"
    assert col.models.get(note.mid)["tmpls"][0]["qfmt"]==FRONT
    yield button("Save changes")
    yield lambda: "then full moon" in col.get_note(note.id).fields[1]
    print("Verified live draft, sandboxed media, CSS, front/back editing, compact layout and independent note save.",flush=True)

run(exercise)
