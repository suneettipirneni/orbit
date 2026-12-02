import json
from pathlib import Path
import aqt
from qt_workflow import run, button, visible, input_value as value

DIALOG="document.querySelector('.field-manager')"


def tick(text):
    return f"""(()=>{{const label=[...document.querySelectorAll('.field-options label')].find(el=>el.innerText.trim()==={json.dumps(text)});
    if(!label)return false;label.querySelector('input').click();return true}})()"""


def exercise(window,base):
    yield visible("Study queue")
    col=aqt.mw.col
    did=col.decks.add_normal_deck_with_name("Astronomy").id
    model=col.models.by_name("Basic")
    col.models.add_field(model,col.models.new_field("Source"))
    col.models.update_dict(model)
    note=col.new_note(col.models.get(model["id"]))
    note.fields=["Which planet has rings?", "Saturn", "Field guide"]
    col.add_note(note,did)
    yield "window.dispatchEvent(new Event('orbit:refresh'))"
    yield visible("Astronomy")
    window.resize(1280,800)
    menu=next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","")=="Workspace")
    next(a for a in menu.actions() if a.text()=="Manage Fields…").trigger()
    yield visible("Field settings")
    yield value('.field-type [data-slot=select-trigger]',model["id"])
    yield button("Select Front")
    window.grab().save(str(base/"manage-fields-wide.png"))
    yield value('[aria-label="Field name"]',"Prompt")
    yield button("Select Source")
    yield button("Move field up")
    yield tick("Sort field")
    yield tick("Initially collapsed")
    yield tick("Open as HTML source")
    yield tick("Remember last input")
    yield value('.field-options input[type="number"]',"17")
    yield button("Add field",DIALOG)
    yield value('[aria-label="Field name"]',"Observatory")
    window.resize(390,740)
    yield "innerWidth<=390 && document.querySelector('.fields-footer').getBoundingClientRect().bottom<=innerHeight"
    window.grab().save(str(base/"manage-fields-compact.png"))
    window.resize(320,600)
    yield "innerWidth<=320 && document.documentElement.scrollWidth<=innerWidth && document.querySelector('.field-manager').scrollWidth<=document.querySelector('.field-manager').clientWidth && document.querySelector('.fields-footer').getBoundingClientRect().bottom<=innerHeight"
    yield button("Save",DIALOG)
    yield "!document.querySelector('.field-manager')"
    assert col.get_note(note.id).items()==[("Prompt","Which planet has rings?"),("Source","Field guide"),("Back","Saturn"),("Observatory","")]
    current=col.models.get(model["id"])
    assert current["sortf"]==1 and current["tmpls"][0]["qfmt"]=="{{Prompt}}"
    window.resize(1280,800)
    yield button("Manage fields…")
    yield visible("Field settings")
    yield value('.field-type [data-slot=select-trigger]',model["id"])
    yield button("Select Source")
    yield button("Remove",DIALOG)
    yield button("Save",DIALOG)
    yield visible("Remove Source and its contents from 1 note?")
    yield button("Keep editing",DIALOG)
    yield button("Cancel",DIALOG)
    yield button("Discard changes",DIALOG)
    assert col.get_note(note.id)["Source"]=="Field guide"
    yield button("Card browser")
    yield button("Edit note")
    yield "!!document.querySelector('#note-field-1.note-source')?.closest('[hidden]')"
    yield button("Source", "document.querySelector('.note-form-body')")
    yield "document.querySelector('#note-field-1')?.textContent==='Field guide' && getComputedStyle(document.querySelector('#note-field-1')).fontSize==='12px' && !document.querySelector('#note-field-1').closest('[hidden]')"
    yield button("Cancel","document.querySelector('.note-form')")
    yield "!document.querySelector('.note-editor')"
    print("Verified desktop field migration, settings, compact save actions and cancelled deletion.",flush=True)

run(exercise)
