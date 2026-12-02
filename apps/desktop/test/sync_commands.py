"""Expose profile sync preferences and engine status to the workspace."""
from time import time

from aqt.operations import QueryOp
from anki.sync import SyncStatus
from sync_settings import profile_settings, server_name, update_settings


def dispatch_sync(mw, session, command, args, reply):
    if command == "syncActivity":
        reply(session.snapshot(mw))
        return
    if command in ("saveSyncSettings", "disconnectSyncAccount"):
        update_settings(mw, session, command, args)
        reply()
        return

    current = mw.col
    pm = mw.pm
    if command == "checkSyncStatus":
        auth = pm.sync_auth()
        if not auth:
            reply(error="Sign in to check sync status.")
            return

        def check(col):
            if col is not current:
                raise ValueError("The open profile changed. Reopen Sync.")
            return col.sync_status(auth)

        def checked(result):
            if mw.col is not current or pm.sync_auth() != auth:
                reply(error="The sync account or connection changed. Check status again.")
                return
            if result.new_endpoint:
                pm.set_current_sync_url(result.new_endpoint)
            states = {
                SyncStatus.NO_CHANGES: "Up to date",
                SyncStatus.NORMAL_SYNC: "Changes to sync",
                SyncStatus.FULL_SYNC: "Full sync required",
            }
            reply({"status": states[result.required], "checked": int(time() * 1000)})

        QueryOp(parent=mw, op=check, success=checked).failure(lambda err: reply(error=err)).run_in_background()
        return
    overview = {
        **profile_settings(pm),
        "server": server_name(pm.custom_sync_url()),
    }

    def read(col):
        if col is not current:
            raise ValueError("The open profile changed. Reopen Sync.")
        cards, notes, decks, last_sync = col.db.first(
            "select (select count(*) from cards), (select count(*) from notes), "
            "(select count(*) from decks), ls from col"
        )
        return {**overview, "lastSync": last_sync, "cards": cards, "notes": notes, "decks": decks}

    QueryOp(parent=mw, op=read, success=reply).failure(lambda err: reply(error=err)).run_in_background()
