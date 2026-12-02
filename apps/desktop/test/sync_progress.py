"""Replace only the pinned Anki collection-sync progress presenter."""
from aqt import gui_hooks, sync
from aqt.main import AnkiQt
from aqt.taskman import TaskManager
from sync_transfer import SyncTransfer


class SyncProgress:
    def __init__(self, prompts):
        self.active = None
        self.closing = False
        self.pending_close = None
        self.completions = None
        gui_hooks.profile_will_close.append(self.profile_closing)
        gui_hooks.profile_did_open.append(self.profile_opened)

        # Menu commands and automatic sync can arrive during the same transfer.
        # Complete both callers after one negotiation, including its direction choice.
        start_sync = AnkiQt._sync_collection_and_media

        def sync_once(mw, after_sync):
            if self.completions is not None:
                self.completions.append(after_sync)
                return
            self.completions = [after_sync]

            def complete():
                callbacks, self.completions = self.completions, None
                for callback in callbacks:
                    callback()

            try:
                start_sync(mw, complete)
            except Exception:
                self.completions = None
                raise

        AnkiQt._sync_collection_and_media = sync_once

        # Anki provides no hook for these three progress windows. Route their
        # worker submissions only, keeping its backup, reopen, callbacks and timers.
        native_progress = TaskManager.with_progress
        phases = {sync.sync_collection.__name__: "sync", sync.full_upload.__name__: "upload",
                  sync.full_download.__name__: "download"}

        def with_progress(manager, task, on_done=None, *args, **kwargs):
            owner = getattr(task, "__qualname__", "").partition(".<locals>.")[0]
            phase = phases.get(owner) if getattr(task, "__module__", None) == sync.__name__ else None
            if not phase:
                return native_progress(manager, task, on_done, *args, **kwargs)
            transfer = SyncTransfer(manager.mw, prompts, phase)
            self.active = transfer

            def done(future):
                self.active = None
                transfer.finish()
                try:
                    on_done(future)
                finally:
                    if self.pending_close:
                        close, self.pending_close = self.pending_close, None
                        close()

            return manager.run_in_background(task, done, uses_collection=kwargs.get("uses_collection", True))

        TaskManager.with_progress = with_progress
        sync.on_normal_sync_timer = self.tick
        sync.on_full_sync_timer = self.tick

        # Electron may quit while the backend is replacing a collection. Let
        # Anki reopen it and finish its callback before profile unload begins.
        unload = AnkiQt.unloadCollection

        def unload_when_idle(mw, onsuccess):
            if self.active:
                self.pending_close = lambda: unload(mw, onsuccess)
                self.active.stop()
            else:
                unload(mw, onsuccess)

        AnkiQt.unloadCollection = unload_when_idle

    def profile_closing(self):
        self.closing = True

    def profile_opened(self):
        self.closing = False

    def tick(self, *_):
        if self.active:
            self.active.update(not self.closing)
