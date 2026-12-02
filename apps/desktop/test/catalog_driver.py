from qt_workflow import paste_source
import json
import aqt
from pathlib import Path
from qt_workflow import run, button, visible


def input_text(selector, value):
    return f"""(()=>{{const el=document.querySelector({json.dumps(selector)});if(!el)return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,{json.dumps(value)});
        el.dispatchEvent(new Event('input',{{bubbles:true}}));return true}})()"""


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    deck = col.decks.add_normal_deck_with_name("Astronomy").id
    image = col.media.add_file(str(Path(__file__).parent/"fixtures"/"lunar-phases.png"))
    for name, values in [
        ("Basic", ["What causes a lunar eclipse?", "Earth casts its shadow on the Moon."]),
        ("Basic (and reversed card)", ["Largest moon of Saturn", "Titan"]),
        ("Basic (type in the answer)", ["Closest planet to the Sun", "Mercury"]),
        ("Basic (optional reversed card)", ["Identify this sequence", f'<img src="{image}">', "yes"]),
        ("Cloze", ["Earth orbits the {{c1::Sun}}.", "One orbit takes a year."]),
    ]:
        model = col.models.by_name(name)
        note = col.new_note(model)
        note.fields = values
        col.add_note(note, deck)
    window.resize(1280, 800)
    menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","") == "Workspace")
    next(a for a in menu.actions() if a.text()=="Note Types and Templates").trigger()
    yield visible("What causes a lunar eclipse?")
    cloze = col.models.by_name("Cloze")["id"]
    yield f"document.getElementById('type-{cloze}--1')?.click() || !!document.getElementById('type-{cloze}--1')"
    yield "document.querySelector('.inline-detail h2')?.innerText==='Cloze'"
    yield "document.querySelector('.type-results img')?.naturalWidth > 0"
    yield visible("Mercury")
    window.grab().save(str(base/"type-library-wide.png"))
    yield button("Manage fields")
    yield f"document.querySelector('.field-type [data-slot=select-trigger]')?.dataset.value==='{cloze}'"
    yield button("Cancel","document.querySelector('.field-manager')")
    yield button("New note type")
    yield input_text(".new-type input","Astronomy recall")
    yield button("Create note type")
    yield "document.querySelector('.inline-detail h2')?.innerText==='Astronomy recall'"
    cloned = col.models.by_name("Astronomy recall")
    assert cloned and cloned["type"]==1
    yield button("Edit template")
    yield visible("Card template editor")
    yield paste_source(".template-source", "<p>Orbital mechanics</p>", append=True)
    yield button("Save templates","document.querySelector('.layout-dialog')")
    yield "!document.querySelector('.layout-dialog')"
    assert "Orbital mechanics" in col.models.get(cloned["id"])["tmpls"][0]["qfmt"]
    assert "Orbital mechanics" not in col.models.get(cloze)["tmpls"][0]["qfmt"]
    yield button("Add note","document.querySelector('.drawer-footer')")
    yield f"""document.querySelector('#editor-destination-model')?.dataset.value==='{cloned["id"]}'"""
    yield """(()=>{const field=document.querySelector('#note-field-0.note-rich');if(!field)return false;field.textContent='Deimos orbits {{c1::Mars}}.';field.dispatchEvent(new Event('input',{bubbles:true}));return true})()"""
    yield button("Add note","document.querySelector('.note-footer')")
    yield "!document.querySelector('.note-editor')"
    assert col.models.use_count(col.models.get(cloned["id"]))==1
    yield button("Card templates")
    yield input_text(".type-search input","Basic (and reversed card)")
    yield button("List view")
    yield "document.querySelectorAll('.type-results button').length===2"
    yield """(()=>{const row=document.querySelectorAll('.type-results button')[1];row.click();return true})()"""
    yield "document.querySelector('.type-section .type-example')?.innerText.includes('Titan')"
    window.resize(390, 740)
    yield "innerWidth<=390 && !document.querySelector('.inline-detail')"
    yield """(()=>{const row=document.querySelectorAll('.type-results button')[1];row.click();return true})()"""
    yield "!!document.querySelector('.detail-drawer .drawer-footer')"
    window.grab().save(str(base/"type-library-compact.png"))
    window.resize(320, 620)
    yield "innerWidth<=320 && document.documentElement.scrollWidth<=innerWidth && document.querySelector('.detail-drawer .drawer-footer').getBoundingClientRect().bottom <= innerHeight+1"
    yield button("Edit template","document.querySelector('.detail-drawer')")
    yield visible("Card template editor")
    yield "document.querySelector('[aria-label=\"Card type\"]')?.dataset.value==='1'"
    yield button("Cancel","document.querySelector('.layout-dialog')")
    yield button("Close details")
    yield input_text(".type-search input","zzz-unmatched")
    yield visible("No matching card templates.")
    print("Verified catalog examples, search, template choice, clone, add, field editor and compact drawer.",flush=True)

run(exercise)
