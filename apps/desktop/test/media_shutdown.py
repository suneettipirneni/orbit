"""Keep the collection open until its media worker has stopped."""
import re
from time import monotonic

from aqt.qt import QTimer
from sync_settings import server_name
from sync_transfer import directional_counts


def media_progress(message):
    # The upstream media monitor supplies three localized display strings.
    # Split at direction arrows, as numbers themselves can contain commas.
    fields = re.split(r"(?<=↓), ", message.translate(dict.fromkeys(range(0x2066, 0x206A))), maxsplit=2)
    if len(fields) == 3:
        added, removed = map(directional_counts, fields[:2])
        if added and removed:
            checked = re.search(r":\s*([\d][\d.,\u202f\u00a0]*)$", fields[2])
            status = f"Files checked · {checked[1]}" if checked else fields[2]
            return status, dict(added=added, removed=removed)
    return message or "Checking attachments…", None


class MediaShutdown:
    def __init__(self, mw, prompts, present, dismiss, is_quitting):
        self.syncer = mw.media_syncer
        self.mw = mw
        self.prompts = prompts
        self.present = present
        self.dismiss = dismiss
        self.is_quitting = is_quitting
        self.disconnected = False
        # Anki calls this instance method just before unloading the collection.
        self.syncer.show_diag_until_finished = self.wait

    def host_lost(self):
        self.disconnected = True
        if self.syncer.is_syncing():
            self.syncer.abort()

    def wait(self, on_finished):
        if not self.syncer.is_syncing():
            on_finished()
            return
        reveal_at = monotonic() + 0.45
        ticket = None
        stopping = False
        timer = QTimer(self.mw)

        def stop(accepted):
            nonlocal stopping
            if accepted and not stopping and self.syncer.is_syncing():
                stopping = True
                self.syncer.abort()

        def poll():
            nonlocal ticket
            if not self.syncer.is_syncing():
                timer.stop()
                timer.deleteLater()
                if ticket:
                    self.prompts.finish(ticket)
                    self.dismiss()
                on_finished()
                return
            if self.disconnected:
                stop(True)
                return
            if monotonic() < reveal_at:
                return
            status, counts = media_progress(self.syncer.last_progress)
            state = dict(phase="media", status=status, transferred=0, total=0, counts=counts, stopping=stopping)
            if ticket:
                self.prompts.update_transfer(ticket, state)
            else:
                title = "Syncing media before quitting" if self.is_quitting() else "Syncing media before closing profile"
                context = f"{self.mw.pm.name} · {server_name(self.mw.pm.custom_sync_url())}"
                action = "Stop sync and quit" if self.is_quitting() else "Stop media sync"
                ticket = self.prompts.ask(title, context, action, stop, transfer=state)
                self.present()

        timer.timeout.connect(poll)
        timer.start(150)
