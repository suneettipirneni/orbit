"""Present Anki's full-sync decision in the active Orbit workspace."""
from urllib.parse import urlsplit

from aqt import gui_hooks
from aqt import sync as anki_sync


class FullSyncChoice:
    def __init__(self, prompts):
        self.prompts = prompts
        self.closing = False
        gui_hooks.profile_will_close.append(self.profile_closing)
        gui_hooks.profile_did_open.append(self.profile_opened)
        # The pinned Anki engine calls this function after negotiating the allowed
        # directions. Its upload/download routines own backup, reopen and media sync.
        anki_sync.full_sync = self.ask

    def profile_opened(self):
        self.closing = False

    def profile_closing(self):
        self.closing = True

    def ask(self, mw, out, on_done):
        if self.closing:
            # No renderer is available during shutdown. Defer the decision until open.
            on_done()
            return
        allowed = {
            out.FULL_SYNC: ["upload", "download"],
            out.FULL_UPLOAD: ["upload"],
            out.FULL_DOWNLOAD: ["download"],
        }.get(out.required)
        if not allowed:
            on_done()
            return
        col, profile, auth = mw.col, mw.pm.name, mw.pm.sync_auth()
        version = col.db.first("select mod, scm, ls from col")
        server_usn = out.server_media_usn if mw.pm.media_syncing_enabled() else None
        endpoint = urlsplit(mw.pm.custom_sync_url() or "")
        server = (endpoint.netloc.rsplit("@", 1)[-1] + endpoint.path.rstrip("/")) or "AnkiWeb"
        account = mw.pm.profile.get("syncUser")

        def answer(direction):
            if not direction or self.closing:
                on_done()
                return

            def transfer():
                if mw.col is not col or mw.pm.name != profile:
                    return
                if (self.closing or mw.pm.sync_auth() != auth
                        or col.db.first("select mod, scm, ls from col") != version):
                    on_done()
                    if not self.closing:
                        self.prompts.ask("Sync changed", "The collection or account changed. Sync again to review the current copies.",
                                         None, lambda _: None)
                    return
                operation = anki_sync.full_upload if direction == "upload" else anki_sync.full_download
                operation(mw, server_usn, on_done)

            mw.closeAllWindows(transfer)

        destination = f"{account} on {server}" if account else server
        self.prompts.ask("Full sync required", f"{profile} · {destination}", None, answer,
                         fullSync={"directions": allowed})
