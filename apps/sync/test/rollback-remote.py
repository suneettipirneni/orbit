"""Exercise real full transfers against the disposable loopback Anki server."""
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

from anki.collection import Collection

operation, endpoint, path = sys.argv[1:]
assert urlparse(endpoint).hostname == "127.0.0.1"
assert operation in ("upload", "download", "status")
assert operation != "download" or not Path(path).exists()
collection = Collection(path)
try:
    auth = collection.sync_login("fixture", "disposable", endpoint)
    auth.endpoint = endpoint
    if operation == "upload":
        collection.sync_media(auth)
        deadline = time.monotonic() + 10
        while collection.media_sync_status().active:
            assert time.monotonic() < deadline, "Fixture media upload timed out"
            time.sleep(0.05)
    if operation == "status":
        status = collection.sync_status(auth)
        assert status.required == status.FULL_SYNC, status
    else:
        collection.full_upload_or_download(
            auth=auth, server_usn=None, upload=operation == "upload"
        )
finally:
    collection.close()

if operation == "download":
    collection = Collection(path)
    try:
        assert collection.db.list("SELECT ease FROM revlog ORDER BY id") == [4]
        assert collection.db.scalar("SELECT name FROM decks WHERE id=1") == "Default"
        assert collection.db.scalar("SELECT count(*) FROM notes") == 3
    finally:
        collection.close()
