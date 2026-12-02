from qt_workflow import paste_source
import json
import aqt
from qt_workflow import run, button, visible

EDITOR = "document.querySelector('.layout-dialog')"
ORDER = "document.querySelector('.type-order-dialog')"


def rename(name):
    return f"""(()=>{{const input=document.querySelector('.order-edit input');if(!input)return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,{json.dumps(name)});
    input.dispatchEvent(new Event('input',{{bubbles:true}}));return true}})()"""


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    model = col.models.by_name("Basic (and reversed card)")
    note = col.new_note(model)
    note.fields = ["Which planet has the Great Red Spot?", "Jupiter"]
    col.add_note(note, 1)
    original = {card.ord: card.id for card in note.cards()}
    window.resize(1280, 800)
    yield button("Card browser")
    yield button("Edit note")
    yield """(()=>{const box=document.querySelector('#note-field-1.note-rich');if(!box)return false;
      box.textContent='Jupiter, a gas giant.';box.dispatchEvent(new InputEvent('input',{bubbles:true}));return true})()"""
    yield button("Fields & templates")
    yield button("Edit templates…")
    yield button("Manage card types", EDITOR)
    yield button("Select Card 2", ORDER)
    yield button("Copy card type", ORDER)
    yield rename("Recall with context")
    yield button("Move card type up", ORDER)
    yield "document.querySelector('.order-list [aria-pressed=true] strong')?.innerText==='Recall with context'"
    window.grab().save(str(base / "card-type-order-wide.png"))
    yield button("Apply to draft", ORDER)
    yield "!document.querySelector('.type-order-dialog') && !!document.querySelector('.layout-dialog')"
    assert len(col.get_note(note.id).cards()) == 2
    assert col.get_note(note.id).fields[1] == "Jupiter"
    yield button("Save templates", EDITOR)
    yield visible("Edit the front of Recall with context")
    assert len(col.get_note(note.id).cards()) == 2
    yield paste_source(".template-source", "Identify the question for {{Back}}")
    yield button("Save templates", EDITOR)
    yield visible("Anki checks 1 note for new cards.")
    yield button("Keep editing", EDITOR)
    assert len(col.get_note(note.id).cards()) == 2
    yield button("Save templates", EDITOR)
    yield button("Apply and save", EDITOR)
    yield visible("3 linked cards")
    cards = {card.ord: card.id for card in col.get_note(note.id).cards()}
    assert (cards[0], cards[2]) == (original[0], original[1])
    yield button("Edit templates…")
    yield button("Manage card types", EDITOR)
    yield button("Select Card 1", ORDER)
    yield button("Remove", ORDER)
    window.resize(320, 660)
    yield "innerWidth<=320 && document.querySelector('.type-order-dialog').scrollWidth<=document.querySelector('.type-order-dialog').clientWidth"
    yield "Math.abs(document.querySelector('.order-actions > button').getBoundingClientRect().top - document.querySelector('.order-moves button').getBoundingClientRect().top) < 4"
    window.grab().save(str(base / "card-type-order-compact.png"))
    yield button("Apply to draft", ORDER)
    yield button("Save templates", EDITOR)
    yield visible("Remove Card 1 and 1 existing card.")
    yield "document.querySelector('.layout-impact .actions').getBoundingClientRect().bottom<=innerHeight"
    yield button("Apply and save", EDITOR)
    yield visible("2 linked cards")
    assert original[0] not in col.get_note(note.id).card_ids()
    assert col.get_note(note.id).fields[1] == "Jupiter"
    yield button("Save changes")
    yield lambda: col.get_note(note.id).fields[1] == "Jupiter, a gas giant."
    print("Verified card type copy, rename, reorder, counted removal, draft isolation and compact confirmation.",flush=True)

run(exercise)
