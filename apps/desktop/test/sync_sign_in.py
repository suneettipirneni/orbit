"""Authenticate against the chosen profile server without opening a Qt dialog."""
from anki.errors import SyncError, SyncErrorKind
from aqt.operations import QueryOp

from sync_settings import profile_settings


class SyncSignIn:
    def __init__(self):
        self.ticket = None

    def cancel(self, mw, ticket):
        if ticket != self.ticket:
            return False
        self.ticket = None
        mw.col.abort_sync()
        return True

    def start(self, mw, args, reply):
        pm, current = mw.pm, mw.col
        profile, version = args["profile"], args["version"]
        ticket = args["ticket"]
        username = args["username"].strip()
        password = args["password"]
        endpoint = pm.custom_sync_url() or None

        def matches():
            return (mw.col is current and pm.name == profile
                    and not pm.sync_auth() and profile_settings(pm)["settingsVersion"] == version)

        if not matches():
            raise ValueError("The profile or sync server changed. Reopen sign-in.")
        if self.ticket is not None:
            raise ValueError("A sign-in is already in progress.")
        self.ticket = ticket

        def authenticate(col):
            if col is not current or self.ticket != ticket:
                return None
            return col.sync_login(username=username, password=password, endpoint=endpoint)

        def failed(error):
            if self.ticket != ticket:
                reply("cancelled")
                return
            self.ticket = None
            if isinstance(error, SyncError) and error.kind == SyncErrorKind.AUTH:
                reply(error="The account or password was incorrect.")
            else:
                reply(error="Could not sign in. Check the sync server and your connection, then try again.")

        def authenticated(auth):
            if self.ticket != ticket:
                reply("cancelled")
                return
            self.ticket = None
            if not matches() or auth is None:
                reply(error="The profile or sync server changed. Reopen sign-in.")
                return
            previous = pm.profile.copy()
            try:
                pm.set_sync_key(auth.hkey)
                pm.set_sync_username(username)
                pm.set_current_sync_url(None)
                pm.save()
            except Exception:
                pm.profile.clear()
                pm.profile.update(previous)
                reply(error="Could not save the sync account in this profile.")
                return
            reply("signedIn")
            mw.on_sync_button_clicked()

        QueryOp(parent=mw, op=authenticate, success=authenticated).failure(failed).run_in_background()
