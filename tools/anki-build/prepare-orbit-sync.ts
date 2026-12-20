// The sync engine needs to hear about edits before Anki finishes saving.
// Calling capture after AnswerCard returns leaves a crash window in which
// the phone remembers a grade but has nothing to send to the Mac.
//
//   Anki starts save -> writes card + history -> Orbit records outbox
//                                                    |
//                         both saved <--- success ---+
//                         both undone <--- error ----+
//
// Install this hook in the cached, pinned Anki source at build time.
// Require one unambiguous anchor so an upstream change fails the build
// instead of quietly moving capture outside the save. Unpaired profiles
// leave the hook empty and keep Anki's usual behavior.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareReplacementGuards } from "./prepare-replacement.ts";
import { prepareFieldMedia } from "./prepare-field-media.ts";
import { prepareImportMedia } from "./prepare-import-media.ts";
import { prepareMediaRepair } from "./prepare-media-repair.ts";
import { prepareSchedulerReads } from "./prepare-scheduler-reads.ts";
import { prepareReplicaSchema } from "./prepare-replica-schema.ts";
import { preparePortableArchives } from "./prepare-portable.ts";

// Keep the pinned core's transaction and exclusive collection ownership intact.
// The callback can fail the same savepoint as AnswerCard, Undo or a note edit.
export function prepareOrbitSync(source: string) {
  function patch(file: string, anchor: string, replacement: string, previousStart?: string) {
    const path = join(source, "rslib/src", file);
    const text = readFileSync(path, "utf8");
    if (text.includes(replacement)) return;
    if (text.split(anchor).length !== 2) throw Error("Orbit Sync patch mismatch in " + file);
    // Replace an earlier generated method in an existing source cache.
    const start = previousStart ? text.indexOf(previousStart) : -1;
    const end = text.indexOf(anchor);
    if (start > end) throw Error("Orbit Sync patch order mismatch in " + file);
    writeFileSync(
      path,
      text.slice(0, start < 0 ? end : start) + replacement + text.slice(end + anchor.length),
    );
  }
  function copyModule(domain: string, module: string, filename: string) {
    const path = join(source, "rslib/src", domain, filename);
    const body = readFileSync(
      new URL(`../../packages/anki-core/native/patches/${module}.rs`, import.meta.url),
      "utf8",
    );
    if (!existsSync(path) || readFileSync(path, "utf8") !== body) writeFileSync(path, body);
  }
  function install(domain: string, module: string, anchor: string, visibility = "") {
    copyModule(domain, module, "orbit.rs");
    patch(domain + "/mod.rs", anchor, anchor + "\n" + visibility + "mod orbit;");
  }
  install("collection", "portable", "pub mod backup;");
  copyModule("collection", "replacement", "orbit_replacement.rs");
  prepareReplacementGuards(patch);
  preparePortableArchives(source, patch);
  prepareReplicaSchema(patch);
  install("backend", "commands", "mod adding;", "pub ");
  // Preserve the pinned DB proxy implementation for reads and writes.
  // The wrapper decides which calls also need the capture savepoint.
  const proxy = readFileSync(
    new URL("../../packages/anki-core/native/patches/dbproxy.rs", import.meta.url),
    "utf8",
  );
  patch(
    "backend/dbproxy.rs",
    "    let resp = match req {",
    `    orbit_db_request(col, req)
}

${proxy}
fn execute_db_request(col: &mut Collection, req: DbRequest) -> Result<DbResult> {
    let resp = match req {`,
    "    orbit_db_request(col, req)",
  );
  // Reuse the pinned rename implementation, including child updates and
  // Anki's name normalization. Only the transaction wrapper differs.
  const rename = `            let existing_deck = col.storage.get_deck(did)?.or_not_found(did)?;
            let mut deck = existing_deck.clone();
            deck.name = NativeDeckName::from_human_name(new_human_name);
            col.update_deck_inner(&mut deck, existing_deck, col.usn()?)`;
  patch(
    "decks/name.rs",
    `        self.transact(Op::RenameDeck, |col| {
${rename}
        })`,
    `        self.transact(Op::RenameDeck, |col| col.orbit_rename_deck_inner(did, new_human_name))
    }

    pub(crate) fn orbit_rename_deck_inner(&mut self, did: DeckId, new_human_name: &str) -> Result<()> {
${rename.replaceAll("col.", "self.")}`,
  );
  install("media", "media_repair", "mod service;");
  prepareMediaRepair(patch);
  prepareImportMedia(patch, copyModule);
  prepareFieldMedia(patch, copyModule);
  prepareSchedulerReads(patch);
  install("revlog", "review_stamp", "pub(crate) mod undo;", "pub ");
  // One bulk grade can write hundreds of rows before the clock advances.
  // Start each search after the previous answer to avoid scanning the
  // same run of occupied milliseconds for every card in the selection.
  patch(
    "scheduler/reviews.rs",
    "            for &card_id in cids {",
    `            let mut next_stamp = 0;
            for &card_id in cids {`,
  );
  patch(
    "scheduler/reviews.rs",
    "                    answered_at_millis: TimestampMillis::now().into(),",
    `                    answered_at_millis: {
                        let now = TimestampMillis::now().0;
                        let stamp = crate::revlog::orbit::local_stamp(&col.storage.db, now.max(next_stamp))?;
                        next_stamp = stamp.saturating_add(1);
                        stamp
                    },`,
  );
  copyModule("scheduler", "study_patch", "orbit_study_patch.rs");
  patch(
    "scheduler/bury_and_suspend.rs",
    "impl Card {",
    '#[path = "orbit_study_patch.rs"]\nmod orbit_study_patch;\n\nimpl Card {',
  );
  install("undo", "review_undo", "mod changes;");
  install("decks", "daily_progress", "mod stats;", "pub ");
  patch(
    "collection/mod.rs",
    "pub struct CollectionState {",
    `pub struct CollectionState {
    pub(crate) orbit_capture: Option<fn(&rusqlite::Connection) -> rusqlite::Result<()>>,`,
  );
  // The ordinary path supplies a no-op. For an identified write, the
  // extra callback can see both the newly sealed packet and the exact undo
  // counter. Passing it down the stack keeps failed calls from leaving a
  // pending ticket on the connection for an unrelated edit to consume.
  patch(
    "collection/transact.rs",
    "        let have_op = op.is_some();",
    `        self.orbit_transact(op, func, |_, _| Ok(()))
    }

    pub(crate) fn orbit_transact<F, R>(
        &mut self,
        op: Option<Op>,
        func: F,
        receipt: impl FnOnce(&rusqlite::Connection, usize) -> rusqlite::Result<()>,
    ) -> Result<OpOutput<R>>
    where
        F: FnOnce(&mut Collection) -> Result<R>,
    {
        let have_op = op.is_some();`,
  );
  patch(
    "collection/transact.rs",
    "                // then commit",
    `                if let Some(capture) = self.state.orbit_capture {
                    capture(&self.storage.db)?;
                }
                // Local-only edit tickets also participate in rollback.
                receipt(&self.storage.db, self.undo_status().last_step)?;
                // then commit`,
    "                if let Some(capture) = self.state.orbit_capture",
  );
  patch(
    "backend/mod.rs",
    "    pub fn i18n(&self)",
    `    pub fn orbit_access(
        &self,
        capture: Option<fn(&rusqlite::Connection) -> rusqlite::Result<()>>,
        may_refresh: bool,
        work: impl FnOnce(
            &rusqlite::Connection,
            Option<fn(&rusqlite::Connection) -> rusqlite::Result<()>>,
        ) -> std::result::Result<(serde_json::Value, bool), String>,
    ) -> std::result::Result<serde_json::Value, String> {
        let mut guard = self.col.lock().map_err(|_| "Collection unavailable")?;
        let col = guard.as_mut().ok_or("Collection closed")?;
        let before = may_refresh.then(|| col.orbit_review_decks());
        // Commands with their own savepoint must use the same capture
        // policy as scheduler writes on this open collection.
        let (mut value, refresh) = work(&col.storage.db, col.state.orbit_capture)?;
        if capture.is_some() { col.state.orbit_capture = capture; }
        if refresh {
            col.orbit_after_sync(before.unwrap_or_default(), &mut value);
        }
        Ok(value)
    }

    pub fn orbit_review_steps(&self) -> std::result::Result<Vec<usize>, String> {
        self.with_col(|col| Ok(col.orbit_review_steps())).map_err(|e| e.to_string())
    }

    pub fn i18n(&self)`,
    "    pub fn orbit_access",
  );
}
