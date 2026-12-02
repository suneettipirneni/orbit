from pathlib import Path

import aqt
from backup_reference import archive_counts
from qt_workflow import button, choose_option, visible


def check_tab(label):
    return f"""(()=>{{const tab=[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent.startsWith('{label}'));tab?.click();return !!tab}})()"""


def tools_menu(window):
    menu=next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","")=="Workspace")
    next(a for a in menu.actions() if a.text()=="Collection Tools…").trigger()


def seed(col, front, back):
    note=col.new_note(col.models.by_name("Basic"))
    note.fields=[front,back]
    col.add_note(note,1)
    return note


def exercise(window, base):
    yield visible("Study queue")
    col=aqt.mw.col
    intact=seed(col,"Which planet has rings?",'<img src="saturn-map.png">')
    duplicate=seed(col,"Which planet has rings?",'Saturn')
    blank=seed(col,"Temporary question","Answer survives")
    blank.fields[0]=""
    col.update_note(blank)
    for file in ("orion-sketch.svg","star-chart.png"):
        col.media.write_data(file,file.encode())
    tools_menu(window)
    yield button("Run checks")
    yield visible("orion-sketch.svg")
    yield visible("saturn-map.png")
    window.grab().save(str(base/"collection-tools-wide.png"))
    yield "(()=>{const input=[...document.querySelectorAll('.check-table label')].find(l=>l.textContent==='orion-sketch.svg')?.querySelector('input');input?.click();return !!input})()"
    yield button("Trash selected (1)…")
    yield button("Cancel","document.querySelector('[data-slot=dialog-content]')")
    path=Path(col.media.dir())/"orion-sketch.svg"
    assert path.exists()
    yield button("Trash selected (1)…")
    yield button("Move to trash","document.querySelector('[data-slot=dialog-content]')")
    yield visible("Restore media trash")
    assert not path.exists()
    assert (path.parent/"star-chart.png").exists()
    assert col.get_note(intact.id).fields==intact.fields
    yield button("Restore media trash")
    yield visible("orion-sketch.svg")
    assert path.read_bytes()==b"orion-sketch.svg"
    yield button("Browse affected notes")
    yield visible("1 matching note")
    assert len(col.find_cards("nid:"+str(intact.id)))==1
    tools_menu(window)
    yield check_tab("Empty cards")
    yield button("Find empty cards")
    yield visible("all cards")
    yield button("Browse cards","document.querySelector('.check-table')")
    yield visible("1 matching card")
    tools_menu(window)
    yield check_tab("Duplicates")
    yield button("Find duplicates")
    yield visible("Which planet has rings?")
    yield button("Browse notes")
    yield visible("2 matching notes")
    tools_menu(window)
    yield check_tab("Empty cards")
    yield button("Find empty cards")
    yield button("Manage all empty cards…")
    dialog = "document.querySelector('[data-slot=dialog-content]')"
    yield visible("Keeping these notes leaves no cards to delete.")
    yield "document.querySelector('[data-slot=dialog-content] button:disabled')?.textContent==='Delete empty cards'"
    yield button("Cancel", dialog)
    yield visible("all cards")
    assert col.get_note(blank.id).fields[1]=="Answer survives"
    yield button("Manage all empty cards…")
    yield "(()=>{const c=document.querySelector('#cleanup-keep-notes');if(!c)return false;c.click();return true;})()"
    yield visible("Deleting 1 card will also delete 1 note.")
    window.grab().save(str(base/"empty-card-cleanup.png"))
    yield button("Delete 1 card and 1 note", dialog)
    yield visible("No empty cards found")
    assert not col.find_notes("nid:"+str(blank.id))
    yield button("Undo cleanup")
    yield visible("Cleanup undone.")
    assert col.get_note(blank.id).fields[1] == "Answer survives"
    yield button("Manage all empty cards…")
    yield visible("Keeping these notes leaves no cards to delete.")
    yield "(()=>{const c=document.querySelector('#cleanup-keep-notes');if(!c)return false;c.click();return true;})()"
    yield button("Delete 1 card and 1 note", dialog)
    yield visible("No empty cards found")
    assert not col.find_notes("nid:"+str(blank.id))
    # Add one invalid fixture record after verifying normal search/edit paths.
    orphan=seed(col,"An orphan in this disposable profile","Only for the repair check")
    orphan_id=orphan.card_ids()[0]
    col.db.execute("delete from notes where id=?",orphan.id)
    yield check_tab("Database")
    yield button("Check and repair…")
    yield button("Cancel","document.querySelector('[data-slot=dialog-content]')")
    assert col.db.scalar("select count(*) from cards where id=?",orphan_id)==1
    yield button("Check and repair…")
    yield button("Back up and repair")
    yield visible("Repairs reported")
    assert col.db.scalar("select count(*) from cards where id=?",orphan_id)==0
    assert col.get_note(duplicate.id).fields==duplicate.fields
    backup=Path(aqt.mw.pm.backupFolder())
    latest = max(backup.glob("*.colpkg"), key=lambda p: (p.stat().st_mtime_ns, p.name))
    assert archive_counts(latest)["cards"] == 3
    yield button("Check and repair…")
    yield button("Back up and repair")
    yield visible("No database issues found")
    window.resize(390,740)
    yield choose_option("document.querySelector('[aria-label=\"Check results\"]')", "Media files")
    yield button("Check media")
    yield visible("orion-sketch.svg")
    yield "window.innerWidth<=390 && document.documentElement.scrollWidth<=innerWidth"
    window.grab().save(str(base/"collection-tools-compact.png"))
    window.resize(320,740)
    yield "window.innerWidth<=320 && document.documentElement.scrollWidth<=innerWidth"
    print("Verified native collection checks, drill-down, cancellation, trash restoration, pre-repair backup and clean recheck.",flush=True)
