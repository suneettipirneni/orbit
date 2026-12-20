//! One sync stream per collection. The backend owns the SQLite connection
//! and serializes these commands with scheduler operations.
//!
//! Each device has a local copy of the collection (a replica). A transaction
//! is a set of database changes that succeed or fail together. COMMIT is
//! the point where those changes become durable. A grade uses two separate
//! transactions so the user can close the app before the network returns.
//! The outbox is the queue of local edits waiting for a server decision.
//!
//! ```text
//! AnswerCard -> capture changed rows -> seal -> outbox  [COMMIT]
//!                                                 |
//! owner reads pending <---------------------------+
//!          |
//!          +--> relay orders operations and returns verdicts
//!                         |
//! apply <- authenticate <-+
//!   +-> confirmed versions, visible rows or retained conflict
//!   +-> outbox retirement, received ID and cursor        [COMMIT]
//! ```
//!
//! On restart the persisted cursor tells us what to pull. Outbox rows tell
//! us what to resend. Reinstall the temporary triggers and key before
//! allowing any new writes. Keep these responsibilities here so iOS and
//! desktop cannot accidentally use different commit boundaries.

//!
//! Start with request.rs for the local command shapes and dispatch.rs
//! for their entry into the collection. replica.rs opens the stream.
//! Follow a local save from journal.rs into outbox.rs. Peer pages enter apply.rs.
//! Each domain below owns a specific part of one of those paths.

mod apply;
mod bulk;
mod command_receipts;
mod conflicts;
mod container_overlay;
mod deletion;
mod dispatch;
pub(crate) mod edit_commands;
mod field_labels;
mod fragments;
pub(crate) mod grade_commands;
mod group;
mod journal;
mod large_reviews;
pub(crate) mod library;
mod local_changes;
mod media_cleanup;
mod merge;
mod names;
mod outbox;
mod packet;
mod preparation;
mod reconcile;
mod recovery;
mod replica;
mod request;
mod review;
mod review_cache;
mod review_contribution;
mod review_days;
mod review_decks;
mod review_packet;
mod review_receipts;
mod review_scope;
mod review_time;
mod review_watch;
pub(crate) use review_watch::Watch as ReviewWatch;
mod rollover;
mod rows;
mod sets;
mod settings;
mod tags;
mod tombstones;
mod versions;

use dispatch::command_input;
pub(crate) use dispatch::invoke;
pub(crate) use preparation::Preparation;
use replica::status;
pub(crate) use sets::apply_study_patch;
