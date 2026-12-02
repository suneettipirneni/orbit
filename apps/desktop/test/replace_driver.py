import time
import aqt
from qt_workflow import run, visible, button, input_value
from fixtures.filtered_collection import seed


def paint():
    deadline = time.monotonic() + 0.45
    return lambda: time.monotonic() >= deadline


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    seed(col)
    window.resize(1440,820)
    yield "window.dispatchEvent(new Event('orbit:refresh'));true"
    yield visible("Geography")
    yield button("Astronomy")
    yield visible("Available today")
    painted = time.monotonic() + 0.65
    yield lambda: time.monotonic() >= painted
    yield paint()
    window.grab().save(str(base/"library-accent-wide.png"))
    yield button("Card browser")
    yield visible("28 matching cards")
    yield "document.querySelectorAll('.grid-state[data-state]').length>10 && !!document.querySelector('.tag-list li[data-tone]')"
    yield paint()
    window.grab().save(str(base/"browser-accent-wide.png"))
    cid=col.find_cards('"What does orbital eccentricity measure?"')[0]
    nid=col.get_card(cid).nid
    yield f"""(()=>{{const b=document.getElementById('card-{cid}')?.closest('tr')?.querySelector('[role=checkbox]');
    if(!b)return false;b.scrollIntoView({{block:"center"}});if(b.getAttribute('aria-checked')!=='true')b.click();return true}})()"""
    menu=next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","")=="Workspace")
    action=next(a for a in menu.actions() if a.text()=="Find and Replace…")
    menu.aboutToShow.emit()
    yield lambda:action.isEnabled()
    action.trigger()
    yield visible("Search the selection")
    yield input_value("#replace-find","orbital")
    yield input_value("#replace-with","planetary")
    yield input_value("#replace-field[data-slot=select-trigger]","field:Front")
    yield "document.querySelector('#replace-form [data-slot=select-trigger][data-value]')!==null"
    yield paint()
    window.grab().save(str(base/"replace-wide.png"))
    window.resize(320,640)
    yield """(()=>{const body=document.querySelector('.detail-drawer .drawer-body');
       const save=document.querySelector('[form=replace-form]')?.getBoundingClientRect();
       return body && body.clientWidth===body.scrollWidth && save?.right<=innerWidth && save.bottom<=innerHeight &&
       document.querySelector('#replace-find')?.value==='orbital'})()"""
    yield paint()
    window.grab().save(str(base/"replace-compact.png"))
    yield button("Replace","document.querySelector('.drawer-footer')")
    yield visible("Updated 1 note.")
    assert col.get_note(nid).fields[0]=="What does planetary eccentricity measure?"
    yield button("Undo")
    yield visible("Find and replace undone.")
    assert col.get_note(nid).fields[0]=="What does orbital eccentricity measure?"
    print("Verified colored grid, scoped field replacement, independent menu action, compact layout and undo.",flush=True)

run(exercise)
