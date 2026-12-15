-- Only run on a disposable snapshot. Native backups and portable
-- exports must remove exactly the same private data. Older collections
-- can lack newer tables. After this script, both callers refuse to
-- publish if any Orbit object remains, then compact the database.
PRAGMA secure_delete=ON;
DROP TABLE IF EXISTS orbit_sets;
DROP TABLE IF EXISTS orbit_set_cards;
DROP TABLE IF EXISTS orbit_set_imports;
DROP TABLE IF EXISTS orbit_stream;
DROP TABLE IF EXISTS orbit_checkpoint;
DROP TABLE IF EXISTS orbit_outbox;
DROP TABLE IF EXISTS orbit_media_jobs;
DROP TABLE IF EXISTS orbit_retired_packs;
DROP TABLE IF EXISTS orbit_fragments;
DROP TABLE IF EXISTS orbit_versions;
DROP TABLE IF EXISTS orbit_proposals;
DROP TABLE IF EXISTS orbit_shadow;
DROP TABLE IF EXISTS orbit_conflicts;
DROP TABLE IF EXISTS orbit_resolutions;
DROP TABLE IF EXISTS orbit_review_heads;
DROP TABLE IF EXISTS orbit_review_slots;
DROP TABLE IF EXISTS orbit_grade_commands;
DROP TABLE IF EXISTS orbit_edit_commands;
DROP TABLE IF EXISTS orbit_large_reviews;
DROP TABLE IF EXISTS orbit_review_links;
DROP TABLE IF EXISTS orbit_conflict_cards;
DROP TABLE IF EXISTS orbit_review_restores;
DROP TABLE IF EXISTS orbit_decisions;
DROP TABLE IF EXISTS orbit_received;
