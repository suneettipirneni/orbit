"""Exercise fast sync and quitting during a real stalled collection request."""
from select import select
from socket import socket
import aqt
from aqt.progress import ProgressDialog
from aqt.qt import QApplication, QEvent, QObject
from astronomy_fixture import add_note
from qt_workflow import button, visible


class NativeProgressWatch(QObject):
    def __init__(self, window):
        super().__init__(window)
        self.shown = False

    def eventFilter(self, obj, event):
        if isinstance(obj, ProgressDialog) and event.type() == QEvent.Type.Show:
            self.shown = True
        return False


def interrupt_on_close(window, log):
    mw = aqt.mw
    watch = NativeProgressWatch(window)
    QApplication.instance().installEventFilter(watch)
    yield """(()=>{window.transferShown=false;new MutationObserver(records=>{
      for(const record of records)for(const node of record.addedNodes){
        if(node.nodeType===1 && node.textContent?.includes('Stop sync'))window.transferShown=true;
      }}).observe(document.body,{childList:true,subtree:true});return true})()"""
    yield button("Sync now")
    yield lambda: bool(log) and not mw.media_syncer.is_syncing()
    yield "!window.transferShown"
    assert not watch.shown

    note = add_note("Pending during transfer", "Keep this unsynced note", 1)
    assert note.id
    old_endpoint = mw.pm.profile.get("currentSyncUrl")
    stalled = socket()
    stalled.bind(("127.0.0.1", 0))
    stalled.listen(2)
    mw.pm.set_current_sync_url(f"http://127.0.0.1:{stalled.getsockname()[1]}/")

    def restore():
        mw.pm.set_current_sync_url(old_endpoint)
        stalled.close()
        aqt.gui_hooks.sync_did_finish.remove(restore)
    aqt.gui_hooks.sync_did_finish.append(restore)
    started = []
    aqt.gui_hooks.sync_will_start.append(lambda: started.append(True))
    yield button("Sync now")
    yield lambda: bool(select([stalled], [], [], 0)[0])
    yield visible("Stop sync")
    mw.on_sync_button_clicked()
    assert len(started) == 1 and not watch.shown
    print("Verified quick sync had no progress popup. Closing the profile during a stalled sync.", flush=True)
