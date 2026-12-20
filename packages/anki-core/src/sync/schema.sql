-- One durable position per collection. Never advance it before replay commits.
CREATE TABLE IF NOT EXISTS orbit_stream (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1),
    identity TEXT NOT NULL,
    cursor INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orbit_outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE NOT NULL,
    body TEXT NOT NULL
);

-- Save descriptors with the note. The independent media journal handles file uploads.
CREATE TABLE IF NOT EXISTS orbit_media_jobs (
    seq INTEGER PRIMARY KEY,
    id TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    hash TEXT NOT NULL,
    size INTEGER NOT NULL,
    pack TEXT NOT NULL,
    offset INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS orbit_media_by_pack ON orbit_media_jobs(pack);
-- Only the last acknowledged job can authorize removal of its private pack.
-- Keep this local to the profile. A restored copy has its own file lifetime.
CREATE TABLE IF NOT EXISTS orbit_retired_packs (
    seq INTEGER PRIMARY KEY,
    pack TEXT UNIQUE NOT NULL
);

CREATE TEMP TABLE IF NOT EXISTS orbit_saved_media (
    name TEXT PRIMARY KEY,
    stamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS orbit_media_by_name ON orbit_media_jobs(name,seq);

-- Large packets may arrive across several ordered pages.
CREATE TABLE IF NOT EXISTS orbit_fragments (
    id TEXT,
    part INTEGER,
    total INTEGER NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY(id,part)
) WITHOUT ROWID;

-- Track accepted versions separately from local proposals still awaiting a verdict.
CREATE TABLE IF NOT EXISTS orbit_versions (
    resource TEXT PRIMARY KEY,
    op TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS orbit_proposals (
    seq INTEGER PRIMARY KEY,
    resource TEXT NOT NULL,
    op TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS orbit_parent ON orbit_proposals(resource,seq);
CREATE INDEX IF NOT EXISTS orbit_by_op ON orbit_proposals(op);

-- Keep the last confirmed rows underneath local edits for deterministic replay.
CREATE TABLE IF NOT EXISTS orbit_shadow (
    kind TEXT,
    k TEXT,
    confirmed TEXT NOT NULL,
    pending INTEGER NOT NULL,
    PRIMARY KEY(kind,k)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS orbit_confirmed_reviews ON orbit_shadow(json_extract(confirmed,'$[1]'))
    WHERE kind='revlog' AND confirmed!='null';
CREATE INDEX IF NOT EXISTS orbit_tag_shadow ON orbit_shadow(k COLLATE unicase) WHERE kind='tags';

-- Keep competing edits and decisions until an explicit resolution is applied.
CREATE TABLE IF NOT EXISTS orbit_conflicts (
    cursor INTEGER PRIMARY KEY,
    id TEXT NOT NULL,
    body TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orbit_resolutions (
    id TEXT PRIMARY KEY,
    choice TEXT NOT NULL,
    version TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orbit_review_heads (
    cid INTEGER PRIMARY KEY,
    id TEXT NOT NULL,
    body TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orbit_decisions (
    id TEXT PRIMARY KEY,
    body TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orbit_received (
    id TEXT PRIMARY KEY,
    cursor INTEGER NOT NULL
) WITHOUT ROWID;

-- Connection-only state. Never write a decrypted key to the persistent schema.
CREATE TEMP TABLE IF NOT EXISTS orbit_local (
    enabled INTEGER,
    secret BLOB
);

CREATE TEMP TABLE IF NOT EXISTS orbit_touched (
    kind TEXT,
    k TEXT,
    prior TEXT,
    PRIMARY KEY(kind,k)
);

-- Match the catalog's identity during capture without scanning every
-- tag already registered by a large import.
CREATE INDEX IF NOT EXISTS temp.orbit_tag_touched ON orbit_touched(k COLLATE unicase) WHERE kind='tags';
