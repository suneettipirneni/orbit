"""Observe native sync lifecycle without choosing a synchronization direction."""
from collections import deque
from time import time
from uuid import uuid4

import aqt
from aqt import gui_hooks
from sync_sign_in import SyncSignIn


class SyncSession:
    def __init__(self, notify, transfers):
        self.transfers = transfers
        self.notify = notify
        self.sign_in = SyncSignIn()
        self.events = deque(maxlen=30)
        self.media_log = deque(maxlen=50)
        self.media_run = None
        self.media_sequence = 0
        self.stopping = False
        self.collection_active = False
        gui_hooks.sync_will_start.append(self.start)
        gui_hooks.sync_did_finish.append(self.finish)
        gui_hooks.media_sync_did_start_or_stop.append(self.media_state)
        gui_hooks.media_sync_did_progress.append(self.media_progress)
        gui_hooks.profile_will_close.append(self.cancel_pending_sign_in)
        # Closing a profile can initiate one more automatic sync before it unloads.
        gui_hooks.profile_did_open.append(self.reset)

    def reset(self):
        self.sign_in.ticket = None
        self.events.clear()
        self.media_log.clear()
        self.media_run = None
        self.media_sequence = 0
        self.stopping = False
        self.collection_active = False

    def cancel_pending_sign_in(self):
        if self.sign_in.ticket and aqt.mw.col:
            self.sign_in.cancel(aqt.mw, self.sign_in.ticket)

    def record(self, source, message):
        self.events.appendleft({"at": int(time() * 1000), "source": source, "message": message})
        self.notify()

    def start(self):
        self.collection_active = True
        self.record("Collection", "Synchronization started")

    def finish(self):
        self.collection_active = False
        # This hook also runs after cancellation or a sync error.
        self.record("Collection", "Synchronization ended")

    def media_state(self, active):
        self.stopping = False
        if active:
            self.media_run = uuid4().hex
            self.record("Media", "Checking attachments")
        else:
            self.notify()

    def media_progress(self, text):
        previous = self.media_log[0] if self.media_log else {}
        if not text or (previous.get("run") == self.media_run and previous.get("message") == text):
            return
        self.media_sequence += 1
        self.media_log.appendleft({"id": self.media_sequence, "run": self.media_run,
                                   "at": int(time() * 1000), "message": text})
        if not aqt.mw.media_syncer.is_syncing():
            self.record("Media", text)
        else:
            self.notify()

    def stop_media(self, mw, ticket):
        if self.media_run != ticket or not mw.media_syncer.is_syncing():
            raise ValueError("This media sync has ended.")
        if not self.stopping:
            mw.media_syncer.abort()
            self.stopping = True
            self.notify()

    def snapshot(self, mw):
        return {
            "collectionActive": self.collection_active,
            "mediaActive": mw.media_syncer.is_syncing(),
            "mediaTicket": self.media_run if mw.media_syncer.is_syncing() else None,
            "mediaStopping": self.stopping,
            "mediaLog": list(self.media_log),
            "events": list(self.events),
        }
