from qt_workflow import input_value
from pathlib import Path
import aqt
from qt_workflow import button, visible
from transfer_dialogs import choose_file
from fixtures.geometry_media import seed_media, diagram


def exercise_media(window, base):
    yield visible("Study queue")
    window.resize(1280, 800)
    col = aqt.mw.col
    seed_media(col, base)
    menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","")=="Workspace")
    next(a for a in menu.actions() if a.text()=="Collection Media").trigger()
    yield button("circle radius.png")
    yield visible("1 note · 1 card")
    yield "document.querySelectorAll('.media-art img').length >= 7"
    yield "document.querySelectorAll('.media-wave i').length===64 && document.querySelector('.media-excerpt')?.textContent.includes('polygon')"
    yield "document.querySelector('[aria-label=\"File preview\"] img')?.naturalWidth > 0"
    window.grab().save(str(base/"collection-media-wide.png"))
    yield button("View notes")
    yield visible("Identify the highlighted construction.")
    yield button("Collection media")
    yield button("Next media page")
    yield visible("13–14 of 14")
    yield button("Previous media page")
    yield button("Audio 1")
    yield button("concert a.wav")
    yield button("Play audio")
    yield "!!document.querySelector('audio[src]')"
    yield button("Close media preview")
    yield button("All 14")
    yield button("List view")
    yield "document.querySelector('.media-table')?.rows.length===13"
    yield input_value('[data-slot=select-trigger][aria-label="Sort media"]', "size")
    yield "document.querySelector('.media-table tbody tr:first-child button')?.textContent==='concert a.wav'"
    yield button("Grid view")
    yield button("circle radius.png")
    yield button("Replace file…")
    yield choose_file()
    target = Path(col.media.dir())/"circle radius.png"
    original = target.read_bytes()
    replacement = base/"Revised.png"
    diagram(replacement,0,"#945e88")
    yield button("Replace file…")
    yield choose_file(replacement)
    yield lambda: target.read_bytes() == replacement.read_bytes()
    assert target.read_bytes() != original
    yield visible("1 note · 1 card")
    yield button("Add file…")
    yield choose_file(replacement)
    yield visible("15 files")
    yield "document.querySelector('.drawer-heading h2')?.textContent==='revised.png'"
    assert (target.parent/"revised.png").read_bytes() == replacement.read_bytes()
    yield button("circle radius.png")
    window.resize(390,740)
    yield "innerWidth<=390 && !document.querySelector('.inline-detail')"
    yield button("circle radius.png")
    yield visible("1 note · 1 card")
    yield "!!document.querySelector('.detail-drawer img') && document.querySelector('.drawer-footer').getBoundingClientRect().bottom<=innerHeight+1"
    window.grab().save(str(base/"collection-media-compact.png"))
    yield button("Close details")
    yield "document.activeElement?.id==='media-circle radius.png'"
    window.resize(320,680)
    yield "innerWidth<=320 && document.documentElement.scrollWidth<=innerWidth"
    yield """(()=>{const el=document.querySelector('[aria-label="Search media"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'unmatched');el.dispatchEvent(new Event('input',{bubbles:true}));return true})()"""
    yield visible("No files match")
    yield button("Check media")
    yield visible("Full Anki report")
    yield visible("worksheet 1.txt")
    print("Verified media grid, references, pagination, filters, playback, replace, add and compact drawer.", flush=True)
