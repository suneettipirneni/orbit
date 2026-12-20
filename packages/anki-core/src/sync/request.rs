//! Commands accepted by the native OrbitSync bridge. The JSON names
//! here are shared by the Mac collection owner and the iOS actor.
//! Keep input decoding separate from transaction and scheduler choices.
//!
//!    host JSON -> Request -> dispatch -> one serialized collection turn
//!
//! This is a local API. The relay accepts only encrypted packets and
//! version claims. A network peer cannot call a local database command.

use super::{conflicts, edit_commands, group, packet::Packet, review_receipts, sets, versions};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub(super) enum Request {
    DeletionPreview {
        target: super::deletion::Target,
        id: String,
    },
    InspectReplica,
    BeginRecovery,
    RecoveryPending,
    FinishRecovery,
    HasPending,
    StudySetImportStatus {
        source: String,
    },
    Enable {
        key: String,
        #[serde(default, rename = "observeLocal")]
        observe_local: bool,
        #[serde(default)]
        seed: Vec<sets::SavedSet>,
    },
    StudyCards {
        ids: Option<Vec<String>>,
        refs: Option<Vec<sets::Card>>,
    },
    StudySets {
        id: Option<String>,
        #[serde(default)]
        refs: bool,
    },
    ImportStudySets {
        source: String,
        sets: Vec<sets::SavedSet>,
    },
    EditStudySet {
        edit: sets::Edit,
    },
    Pending {
        #[serde(default, rename = "watchOutbox")]
        watch_outbox: bool,
        limit: Option<usize>,
        after: Option<String>,
    },
    UploadStatus {
        #[serde(rename = "operationId")]
        operation_id: String,
    },
    AnswerTime {
        now: i64,
    },
    EditReceipt {
        edit: edit_commands::Ticket,
    },
    GradeCommand {
        #[serde(rename = "commandId")]
        command_id: String,
    },
    WatchReview {
        #[serde(rename = "cardId")]
        card_id: String,
    },
    ReviewAffected {
        watch: super::review_watch::Watch,
        keys: Vec<String>,
    },
    ReviewReceipt {
        entry: review_receipts::Rating,
    },
    ReviewLog {
        entries: Vec<review_receipts::Rating>,
    },
    TakeLocalChanges,
    ObserveTables {
        #[serde(default)]
        rows: bool,
    },
    TakeTableChanges,
    LibraryItems,
    ReviewDays {
        boundaries: Vec<i64>,
    },
    Status,
    MediaCleanup {
        names: Vec<String>,
    },
    RetainBeforeTrash {
        names: Vec<String>,
    },
    MediaJobCount,
    MediaJobs {
        #[serde(default)]
        review: Vec<String>,
    },
    FinishMediaJobs {
        ids: Vec<String>,
    },
    Conflicts,
    InspectConflicts {
        before: Option<i64>,
        #[serde(rename = "cardId")]
        card_id: Option<i64>,
    },
    ResolveConflict {
        watch: Option<super::review_watch::Watch>,
        id: String,
        version: String,
        choice: conflicts::Choice,
    },
    ApplyGroup {
        watch: Option<super::review_watch::Watch>,
        entries: Vec<group::Entry>,
    },
    BeginApply {
        watch: Option<super::review_watch::Watch>,
        cursor: i64,
        packet: Packet,
        verdict: Option<versions::Verdict>,
    },
    ContinueApply {
        watch: Option<super::review_watch::Watch>,
        cursor: i64,
        id: String,
    },
    Apply {
        watch: Option<super::review_watch::Watch>,
        cursor: i64,
        packet: Packet,
        verdict: Option<versions::Verdict>,
    },
}
