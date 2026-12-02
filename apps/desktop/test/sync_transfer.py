"""Publish one collection transfer to the workspace while the backend owns its database."""
import re
from time import monotonic
from sync_settings import server_name


def directional_counts(text):
    # Anki exposes localized display strings. Preserve the original when a
    # translation uses a different layout; never guess a missing count.
    plain = re.sub(r"[\u2066-\u2069]", "", text)
    match = re.search(r"([\d][\d.,\u00a0\u202f]*)\s*↑\s*([\d][\d.,\u00a0\u202f]*)\s*↓\s*$", plain)
    return match.groups() if match else None


class SyncTransfer:
    def __init__(self, mw, prompts, phase):
        self.col = mw.col
        self.prompts = prompts
        self.phase = phase
        self.title = {"sync": "Syncing collection", "upload": "Uploading collection",
                      "download": "Downloading collection"}[phase]
        self.destination = f"{mw.pm.name} · {server_name(mw.pm.custom_sync_url())}"
        self.reveal_at = monotonic() + 0.45
        self.ticket = None
        self.stopping = False

    def stop(self, accepted=True):
        if accepted and not self.stopping:
            self.stopping = True
            self.col.abort_sync()

    def update(self, visible):
        if self.stopping:
            # Cancellation can first arrive while the task is queued or backing up.
            self.col.abort_sync()
        if not visible or monotonic() < self.reveal_at:
            return
        progress = self.col.latest_progress()
        detail = "Connecting to server…" if self.phase == "sync" else "Preparing collection…"
        transferred, total = 0, 0
        counts = None
        if self.phase == "sync" and progress.HasField("normal_sync"):
            normal = progress.normal_sync
            added, removed = directional_counts(normal.added), directional_counts(normal.removed)
            if added and removed:
                counts = {"added": added, "removed": removed}
                detail = normal.stage or detail
            else:
                detail = "\n".join(filter(None, (normal.stage, normal.added, normal.removed))) or detail
        elif self.phase != "sync" and progress.HasField("full_sync"):
            transferred, total = progress.full_sync.transferred, progress.full_sync.total
            if total:
                detail = ("Checking collection…" if transferred >= total else
                          "Sending collection…" if self.phase == "upload" else "Receiving collection…")
        state = dict(status="Stopping sync…" if self.stopping else detail,
                     transferred=transferred, total=total, stopping=self.stopping, phase=self.phase, counts=counts)
        if self.ticket is None:
            self.ticket = self.prompts.ask(self.title, self.destination, None, self.stop, transfer=state)
        else:
            self.prompts.update_transfer(self.ticket, state)

    def finish(self):
        if self.ticket:
            self.prompts.finish(self.ticket)
