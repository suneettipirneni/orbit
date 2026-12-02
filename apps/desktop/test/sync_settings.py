"""Read and update the active profile's synchronization preferences."""
from hashlib import sha256
from json import dumps
from urllib.parse import urlsplit
from anki.utils import int_time


def server_name(endpoint):
    if not endpoint:
        return "AnkiWeb"
    try:
        return urlsplit(endpoint).hostname or "Custom server"
    except ValueError:
        return "Custom server"


def profile_settings(pm):
    settings = {
        "automatic": pm.auto_syncing_enabled(),
        "mediaEnabled": pm.media_syncing_enabled(),
        "periodicMinutes": pm.periodic_sync_media_minutes(),
        "timeoutSeconds": pm.network_timeout(),
        "endpoint": pm.custom_sync_url() or "",
        "signedIn": bool(pm.sync_auth()),
        "account": pm.profile.get("syncUser") or "",
    }
    version = sha256(dumps(settings, sort_keys=True).encode()).hexdigest()
    return {**settings, "settingsVersion": version}


def update_settings(mw, session, command, args):
    pm = mw.pm
    if args["profile"] != pm.name or args["version"] != profile_settings(pm)["settingsVersion"]:
        raise ValueError("Sync settings changed. Close this dialog and reopen it to load the current settings.")
    if session.collection_active or mw.media_syncer.is_syncing():
        raise ValueError("Wait for the current sync to finish before changing settings.")

    settings = args.get("settings") if command == "saveSyncSettings" else None
    changed_server = settings is not None and settings["endpoint"] != (pm.custom_sync_url() or "")
    if changed_server and settings["endpoint"]:
        address = settings["endpoint"]
        url = urlsplit(address)
        if url.scheme not in ("http", "https") or not url.hostname or any(c.isspace() for c in address) or "\\" in address:
            raise ValueError("Enter an HTTP or HTTPS server URL.")
        _ = url.port  # Reject invalid ports before changing the account or collection.

    previous = pm.profile.copy()
    try:
        if (changed_server or settings is None) and pm.sync_auth():
            mw.col.media.force_resync()
            pm.clear_sync_auth()
        if settings is not None:
            pm.profile.update(autoSync=settings["automatic"], syncMedia=settings["mediaEnabled"])
            pm.set_periodic_sync_media_minutes(settings["periodicMinutes"])
            pm.set_network_timeout(settings["timeoutSeconds"])
            pm.set_custom_sync_url(settings["endpoint"])
            if args["fullSync"]:
                # Status checks compare schema times, but sync negotiation can
                # short-circuit when the local and remote modification times match.
                now = int_time(1000)
                mw.col.db.execute(
                    "update col set scm=max(scm+1, ls+1, ?), mod=max(mod+1, ls+1, ?)",
                    now, now,
                )
        pm.save()
    except Exception:
        pm.profile.clear()
        pm.profile.update(previous)
        raise
