"""Route the pinned Anki sync engine's notices to the active workspace."""
from bs4 import BeautifulSoup

from anki.errors import Interrupted, NetworkError, SyncError, SyncErrorKind
from aqt import gui_hooks, mediasync, sync
from sync_settings import server_name


def error_details(message):
    # The backend redacts request URLs and can leave an empty placeholder.
    return "\n".join(line.removeprefix("Error details: ").replace(" for url ()", "")
                     for line in message.splitlines() if line.strip())


class SyncNotices:
    def __init__(self, prompts):
        self.prompts = prompts
        self.closing = False
        self.generation = 0
        gui_hooks.profile_will_close.append(self.profile_closing)
        gui_hooks.profile_did_open.append(self.profile_opened)
        gui_hooks.sync_will_start.append(self.sync_started)
        # These bindings belong only to the sync modules. MediaSyncer still
        # owns logging, periodic-error suppression and cancellation.
        sync.handle_sync_error = self.collection_error
        sync.showText = self.server_message
        mediasync.show_info = self.media_error

    def profile_closing(self):
        self.closing = True

    def profile_opened(self):
        self.closing = False

    def sync_started(self):
        self.generation += 1

    def notice(self, title, message, **details):
        if not self.closing:
            self.prompts.ask(title, message, None, lambda _: None, **details)

    def collection_error(self, mw, error):
        if isinstance(error, Interrupted):
            return
        if isinstance(error, SyncError) and error.kind is SyncErrorKind.AUTH:
            mw.pm.clear_sync_auth()
            self.notice("Sign in to sync again", "Your sync server rejected this account’s credentials.",
                        diagnostics=str(error))
        elif isinstance(error, NetworkError):
            if self.closing:
                return
            col, auth, generation = mw.col, mw.pm.sync_auth(), self.generation

            def retry(accepted):
                if not accepted or self.closing:
                    return
                if (mw.col is not col or not auth or mw.pm.sync_auth() != auth
                        or self.generation != generation or mw.media_syncer.is_syncing()):
                    self.notice("Sync changed", "Check the current account and sync status before trying again.")
                    return
                mw.on_sync_button_clicked()

            server = server_name(mw.pm.custom_sync_url())
            self.prompts.ask("Couldn’t reach the sync server",
                             f"Check your connection to {server} or review the address in Sync settings.",
                             "Retry sync", retry, diagnostics=error_details(str(error)), dismissLabel="Close")
        else:
            self.notice("Collection sync failed", str(error))

    def media_error(self, message, **_):
        self.notice("Media sync failed", "Open the media log for transfer activity, or sync again to retry.",
                    diagnostics=error_details(message))

    def server_message(self, message, **_):
        # Keep the server's message and link destinations readable as plain text.
        document = BeautifulSoup(message, "html.parser")
        for link in document.find_all("a", href=True):
            address = link["href"]
            if address and address != link.get_text(strip=True):
                link.append(f" ({address})")
        for br in document.find_all("br"):
            br.replace_with("\n")
        for block in document.find_all(["p", "div", "li"]):
            block.append("\n")
        self.notice("Message from the sync server", document.get_text().strip())
