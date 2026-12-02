"""Native Orbit clients upload, download and exchange incremental edits on loopback."""
import json
import os
from pathlib import Path
from select import select
from socket import socket

from transfer_dialogs import choose_file
from qt_workflow import run, button, visible, input_value
import aqt
from astronomy_fixture import add_note, seed, check_shared
from sync_progress_workflow import interrupt_on_close
from aqt.qt import QApplication, QMessageBox, Qt

QApplication.setAttribute(Qt.ApplicationAttribute.AA_DontUseNativeDialogs)
endpoint = os.environ["ORBIT_TEST_ENDPOINT"]
fixture = Path(os.environ["ORBIT_SYNC_FIXTURE"])
phase = os.environ["ORBIT_SYNC_PHASE"]
log = []
aqt.gui_hooks.sync_did_finish.append(lambda: log.append("finished"))


def dialog_of(kind):
    return next((w for w in QApplication.topLevelWidgets() if isinstance(w, kind) and w.isVisible()), None)


def configure(server=endpoint):
    yield visible("Custom server URL")
    yield "(()=>{const el=document.querySelector('[role=dialog] [role=switch]'); if(!el)return false; if(el.getAttribute('aria-checked')==='true') el.click();return true})()"
    yield input_value("#sync-endpoint", server)
    yield button("Save changes", "document.querySelector('[role=dialog]')")
    yield lambda: aqt.mw.pm.sync_endpoint() == server and not aqt.mw.pm.auto_syncing_enabled()


def login(valid=True):
    dialog = "document.querySelector('[role=dialog]')"
    yield visible("Username")
    yield input_value("#sync-username", "orbit")
    yield input_value("#sync-password", os.environ["ORBIT_TEST_PASSWORD"] if valid else "wrong-test-password")
    yield button("Sign in and sync", dialog)


def cancel_pending_login():
    with socket() as stalled:
        stalled.bind(("127.0.0.1", 0))
        stalled.listen(2)
        yield button("Configure")
        yield from configure(f"http://127.0.0.1:{stalled.getsockname()[1]}/")
        yield button("Sign in to sync")
        yield from login()
        yield lambda: bool(select([stalled], [], [], 0)[0])
        yield visible("Signing in…")
        yield button("Cancel", "document.querySelector('[role=dialog]')")
        yield "!document.querySelector('[role=dialog]')"
    assert not aqt.mw.pm.sync_auth() and not log


def changed_server_before_submit():
    dialog = "document.querySelector('[role=dialog]')"
    with socket() as other:
        other.bind(("127.0.0.1", 0))
        other.listen(1)
        yield button("Sign in to sync")
        yield visible("Username")
        aqt.mw.pm.set_custom_sync_url(f"http://127.0.0.1:{other.getsockname()[1]}/")
        try:
            yield from login()
            yield visible("The profile or sync server changed. Reopen sign-in.")
            assert not select([other], [], [], 0)[0] and not aqt.mw.pm.sync_auth()
        finally:
            aqt.mw.pm.set_custom_sync_url(endpoint)
        yield button("Cancel", dialog)
        yield "!document.querySelector('[role=dialog]')"


dialog = "document.querySelector('[role=dialog][data-slot=dialog-content]')"


def choose_full_sync(choice, window=None, base=None):
    yield visible("Choose a collection to keep")
    yield f"{dialog}?.querySelectorAll('[role=radio]').length === 2"
    yield f"![...{dialog}.querySelectorAll('[role=radio]')].some(el => el.getAttribute('aria-checked') === 'true')"
    yield f"[...{dialog}.querySelectorAll('button')].some(el => el.textContent === 'Continue' && el.disabled)"
    if choice == "Cancel":
        yield button(choice, dialog)
        return
    value = "upload" if choice == "Replace server copy" else "download"
    yield f"(()=>{{const el={dialog}?.querySelector('[role=radio][data-slot=radio-group-item]'); if(!el)return false; document.querySelector('label[for=full-sync-{value}]').click(); return true}})()"
    if window:
        yield visible(choice)
        window.grab().save(str(base / "full-sync-choice.png"))
        window.resize(320, 568)
        yield "innerWidth<=320 && document.documentElement.scrollWidth<=320"
        window.grab().save(str(base / "full-sync-choice-compact.png"))
    yield button(choice, dialog)
    if window:
        window.resize(1240, 800)


def settled(number):
    return lambda: len(log) >= number and not aqt.mw.media_syncer.is_syncing()


def stop_slow_media_sync(window, base):
    mw = aqt.mw
    original = mw.pm.profile.get("currentSyncUrl")
    dialog = "document.querySelector('[role=dialog][data-slot=dialog-content]')"
    # Hold the HTTP connection open so the real transfer can be stopped from the log.
    with socket() as stalled:
        stalled.bind(("127.0.0.1", 0))
        stalled.listen(2)
        mw.pm.set_current_sync_url(f"http://127.0.0.1:{stalled.getsockname()[1]}/")
        try:
            # Start the engine's transfer before monitoring. A queued collection
            # refresh can otherwise let an idle monitor finish before the transfer starts.
            mw.col.sync_media(mw.pm.sync_auth())
            mw.media_syncer.start_monitoring()
            yield lambda: bool(select([stalled], [], [], 0)[0])
            yield button("Media log")
            yield visible("Media sync in progress")
            yield button("Close log", dialog)
            assert mw.media_syncer.is_syncing()
            yield button("Media log")
            yield visible("Media sync in progress")
            yield visible("Earlier syncs")
            window.grab().save(str(base / "media-sync-log-active.png"))
            yield button("Stop media sync", dialog)
            yield lambda: not mw.media_syncer.is_syncing()
            yield visible("Media sync is idle")
            yield f"!{dialog}.innerText.includes('Stop media sync')"
            yield button("Close log", dialog)
        finally:
            mw.pm.set_current_sync_url(original)


def exercise(window, base):
    yield visible("Study queue")
    assert aqt.mw.col.db.scalar("select * from pragma_locking_mode") == "normal"
    if phase == "defer-on-close":
        add_note("Pending during shutdown", "Only on this device", 1)
        aqt.mw.col.mod_schema(check=False)
        aqt.mw.pm.profile["autoSync"] = True
        aqt.mw.pm.save()
        return
    if phase == "resume-on-open":
        yield visible("Choose a collection to keep")
        assert aqt.mw.col.find_notes('"Pending during shutdown"')
        yield from choose_full_sync("Replace device copy")
        yield settled(1)
        assert not aqt.mw.col.find_notes('"Pending during shutdown"')
        aqt.mw.pm.profile["autoSync"] = False
        aqt.mw.pm.save()
        check_shared(json.loads(fixture.read_text()))
        print("Verified shutdown deferred replacement and startup restored the direction choice.", flush=True)
        return
    if phase == "upload":
        fixture.write_text(json.dumps(seed()))
    yield button("Sync")
    if phase == "close-transfer":
        yield from interrupt_on_close(window, log)
        return
    if phase == "reopen-transfer":
        assert len(aqt.mw.col.find_notes('"Pending during transfer"')) == 1
        yield button("Sync now")
        yield settled(1)
        yield button("Check status")
        yield visible("Up to date")
        return
    if phase in ("offline", "retry", "confirm-retry"):
        col = aqt.mw.col
        if phase == "offline":
            add_note("Observed offline", "Saved before reconnecting", 1)
            last_sync = col.db.scalar("select ls from col")
        yield button("Sync now")
        if phase == "offline":
            yield visible("Couldn’t reach the sync server")
            assert dialog_of(QMessageBox) is None
            yield button("Error details", dialog)
            yield visible("A network error occurred.")
            yield button("Close", dialog)
            yield f"!{dialog}"
        yield settled(1)
        assert len(col.find_notes('"Observed offline"')) == 1
        if phase == "offline":
            assert col.db.scalar("select ls from col") == last_sync
            col.sync_media(aqt.mw.pm.sync_auth())
            aqt.mw.media_syncer.start_monitoring()
            yield visible("Media sync failed")
            assert dialog_of(QMessageBox) is None
            yield button("Error details", dialog)
            yield visible("A network error occurred.")
            yield button("Close", dialog)
            yield f"!{dialog}"
            yield button("Media log")
            yield visible("Media sync failed")
            yield button("Close log", dialog)
        check_shared(json.loads(fixture.read_text()))
        if phase == "retry":
            aqt.mw.pm.set_sync_key("expired-test-token")
            yield button("Sync now")
            yield visible("Sign in to sync again")
            assert not aqt.mw.pm.sync_auth() and dialog_of(QMessageBox) is None
            yield button("Close", dialog)
            yield button("Sign in to sync")
            yield from login()
            yield settled(3)
            assert aqt.mw.pm.sync_auth()
            yield button("Configure")
            yield input_value("#sync-endpoint", endpoint + "another/")
            yield visible("Changing the server signs you out.")
            yield button("Save and sign out", "document.querySelector('[role=dialog]')")
            yield visible("Signed out")
            assert not aqt.mw.pm.sync_auth() and aqt.mw.pm.sync_endpoint() == endpoint + "another/"
            check_shared(json.loads(fixture.read_text()))
        if phase == "confirm-retry":
            yield button("Sign out")
            yield button("Cancel", "document.querySelector('[role=dialog]')")
            assert aqt.mw.pm.sync_auth()
            yield button("Sign out")
            yield button("Sign out", "document.querySelector('[role=dialog]')")
            yield visible("Signed out")
            assert not aqt.mw.pm.sync_auth()
            check_shared(json.loads(fixture.read_text()))
        print("Verified", phase, flush=True)
        return
    if phase == "reconcile":
        col = aqt.mw.col
        add_note("Private local observation", "Created on the second device", 1)
        col.mod_schema(check=False)
        yield button("Sync now")
        yield from choose_full_sync("Replace device copy")
        yield settled(1)
        assert not aqt.mw.col.find_notes('"Private local observation"')
        assert aqt.mw.col.find_notes('"First device observation"')
        check_shared(json.loads(fixture.read_text()))
        print("Verified full download replaced the second profile and kept the synced history.", flush=True)
        return
    if phase != "receive-edits":
        yield visible("Signed out")
        if phase == "upload":
            yield button("Configure")
            yield visible("Custom server URL")
            aqt.mw.pm.set_network_timeout(90)
            yield button("Save changes", "document.querySelector('[role=dialog]')")
            yield visible("Sync settings changed.")
            assert aqt.mw.pm.network_timeout() == 90
            yield button("Cancel", "document.querySelector('[role=dialog]')")
            yield "!document.querySelector('[role=dialog]')"
            yield from cancel_pending_login()
        yield button("Configure")
        yield from configure()
        yield lambda: aqt.mw.pm.sync_endpoint() == endpoint
        if phase == "upload":
            yield from changed_server_before_submit()
        yield button("Sign in to sync")
        if phase == "upload":
            yield from login(False)
            yield visible("The account or password was incorrect.")
            assert not aqt.mw.pm.sync_auth() and not log
        yield from login()
        yield visible("Upload this collection?" if phase == "upload" else "Download the server collection?")
        yield button("Cancel", dialog)
        yield settled(1)
        if phase == "download":
            assert aqt.mw.col.db.scalar("select count(*) from notes") == 0
        yield button("Sync now")
        yield button("Replace server copy" if phase == "upload" else "Replace device copy", dialog)
        yield settled(2)
    else:
        assert aqt.mw.pm.sync_endpoint() == endpoint
        yield button("Sync now")
        yield settled(1)

    data = json.loads(fixture.read_text())
    check_shared(data)
    col = aqt.mw.col
    if phase == "download":
        note = col.get_note(data["note"])
        note.tags = ["verified"]
        note.fields[1] += " Observed with a telescope."
        col.update_note(note)
        col.remove_notes([data["obsolete"]])
        add_note("Which planet is the largest?", "Jupiter [sound:planet.wav]", data["deck"])
        planet = base / "Planet.WAV"
        planet.write_bytes(b"RIFF-test-attachment")
        original = Path(col.media.dir()) / "rings.svg"
        source = base / "revised.svg"
        source.write_bytes(original.read_bytes().replace(b'rx="7"', b'rx="9"'))
        yield button("Collection media")
        yield button("Add file…")
        yield choose_file(planet)
        yield lambda: (Path(col.media.dir()) / "planet.wav").is_file()
        yield button(original.name)
        yield button("Replace file…")
        yield choose_file(source)
        yield lambda: original.read_bytes() == source.read_bytes()
        yield button("Sync")
        data["media"] = source.read_bytes().hex()
        fixture.write_text(json.dumps(data))
        yield button("Sync now")
        yield settled(3)
    if phase == "receive-edits":
        assert not col.find_notes("nid:" + str(data["obsolete"]))
        assert "verified" in col.get_note(data["note"]).tags
        assert "telescope" in col.get_note(data["note"]).fields[1]
        assert len(col.find_cards("Jupiter")) == 1
        assert (Path(col.media.dir()) / "planet.wav").read_bytes() == b"RIFF-test-attachment"
        yield button("Check status")
        yield visible("Up to date")
        yield button("Media log")
        yield "document.querySelector('[role=dialog] ol li')?.innerText.trim().length > 0"
        yield visible("Media sync is idle")
        window.grab().save(str(base / "media-sync-log.png"))
        window.resize(320, 568)
        yield "innerWidth <= 320 && document.querySelector('[role=dialog]').getBoundingClientRect().right <= innerWidth"
        window.grab().save(str(base / "media-sync-log-compact.png"))
        yield button("Close log", "document.querySelector('[role=dialog]')")
        window.resize(1240, 800)
        yield visible("Synchronization ended")
        assert col.db.scalar("select ls from col") > 0
        window.grab().save(str(base / "sync-wide.png"))
        window.resize(390, 740)
        yield "innerWidth <= 390 && document.documentElement.scrollWidth <= innerWidth"
        window.grab().save(str(base / "sync-compact.png"))
        window.resize(320, 740)
        yield "innerWidth <= 320 && document.documentElement.scrollWidth <= innerWidth"
        window.resize(1240, 800)
        add_note("First device observation", "Keep after conflict cancellation", data["deck"])
        yield button("Configure")
        yield "(()=>{const el=document.querySelector('[role=dialog] [role=checkbox]');if(!el)return false;el.click();return true})()"
        yield button("Save changes", "document.querySelector('[role=dialog]')")
        yield lambda: bool(col.schema_changed())
        yield button("Check status")
        yield visible("Full sync required")
        yield button("Sync now")
        yield from choose_full_sync("Cancel")
        yield settled(2)
        assert col.find_notes('"First device observation"')
        yield button("Sync now")
        yield visible("Choose a collection to keep")
        add_note("Edited during full sync choice", "Preserve this note", data["deck"])
        yield from choose_full_sync("Replace device copy")
        yield visible("The collection or account changed.")
        yield button("Close", dialog)
        yield settled(3)
        assert col.find_notes('"Edited during full sync choice"')
        yield button("Sync now")
        yield from choose_full_sync("Replace server copy", window, base)
        yield settled(4)
        assert aqt.mw.col.find_notes('"First device observation"')
        yield from stop_slow_media_sync(window, base)
    assert aqt.mw.col.db.scalar("select * from pragma_locking_mode") == "normal"
    print("Verified native sync phase", phase, flush=True)


run(exercise)
