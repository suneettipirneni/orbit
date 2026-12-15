-- Install only after journal.rs verifies the existing stream and queue.
CREATE TABLE IF NOT EXISTS scans(singleton INTEGER PRIMARY KEY,stamp TEXT,checked INTEGER);
CREATE TABLE IF NOT EXISTS stream(singleton INTEGER PRIMARY KEY CHECK(singleton=1), identity TEXT, cursor INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS files(name TEXT PRIMARY KEY, local TEXT NOT NULL, stamp TEXT, confirmed TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS initial(name TEXT PRIMARY KEY,hash TEXT NOT NULL,size INTEGER NOT NULL,
    chunks TEXT NOT NULL,next TEXT UNIQUE NOT NULL,position INTEGER NOT NULL DEFAULT 0,
    offset INTEGER NOT NULL DEFAULT 0,failures INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS initial_order ON initial(failures);
CREATE TABLE IF NOT EXISTS staged(id TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS outbox(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,body TEXT,name TEXT);
CREATE INDEX IF NOT EXISTS pending_by_file ON outbox(name);
CREATE TABLE IF NOT EXISTS received(id TEXT PRIMARY KEY,cursor INTEGER UNIQUE);
CREATE TABLE IF NOT EXISTS partial(transfer TEXT PRIMARY KEY, name TEXT,base TEXT,hash TEXT,size INTEGER,offset INTEGER);
CREATE TABLE IF NOT EXISTS partial_seek(transfer TEXT, offset INTEGER, cursor INTEGER UNIQUE, digest BLOB NOT NULL, PRIMARY KEY(transfer,offset));
CREATE TABLE IF NOT EXISTS repair_scan(singleton INTEGER PRIMARY KEY CHECK(singleton=1), cursor INTEGER NOT NULL, digest BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS install(name TEXT PRIMARY KEY,hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS preview_receipt(singleton INTEGER PRIMARY KEY CHECK(singleton=1), cursor INTEGER NOT NULL, digest TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS previews(name TEXT PRIMARY KEY, through INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS conflicts(cursor INTEGER PRIMARY KEY,name TEXT,previous TEXT,incoming TEXT);
CREATE INDEX IF NOT EXISTS conflicts_by_file ON conflicts(name,cursor);

-- A peer can replace or delete a file while an offline device is
-- writing a note that uses it. Keep the old digest addressable from
-- that field without manufacturing an unresolved media conflict.
CREATE TABLE IF NOT EXISTS removed_versions(
    cursor INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    previous TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS removed_by_file ON removed_versions(name,cursor);

-- Move superseded, unfinished seed downloads out of the install queue.
-- Even an older client reading "initial" must never publish these files.
CREATE TABLE IF NOT EXISTS archived_seed(
    name TEXT PRIMARY KEY, hash TEXT NOT NULL, size INTEGER NOT NULL,
    chunks TEXT NOT NULL, next TEXT UNIQUE NOT NULL, position INTEGER NOT NULL,
    offset INTEGER NOT NULL, failures INTEGER NOT NULL, cursor INTEGER UNIQUE NOT NULL
);
CREATE INDEX IF NOT EXISTS archived_seed_order ON archived_seed(failures);

-- The working path is already occupied. Keep the encrypted object IDs
-- available for private recovery without scheduling a live install.
CREATE TABLE IF NOT EXISTS seed_fallback(
    name TEXT PRIMARY KEY, hash TEXT NOT NULL, size INTEGER NOT NULL, chunks TEXT NOT NULL
) WITHOUT ROWID;

-- Older clients insert four positional values into seed_fallback. Keep
-- optional resume data separate so their writes still work. A missing
-- checkpoint simply means recovery starts at the first encrypted chunk.
CREATE TABLE IF NOT EXISTS seed_prefix(
    name TEXT PRIMARY KEY, next TEXT NOT NULL, position INTEGER NOT NULL, offset INTEGER NOT NULL
) WITHOUT ROWID;

-- Only a committed replacement can retire a partial pairing download.
CREATE TABLE IF NOT EXISTS retired_seed(
    seq INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL
);
