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
  function install(domain: string, module: string, anchor: string, visibility = "") {
    const path = join(source, "rslib/src", domain, "orbit.rs");
    const body = readFileSync(new URL(`./patches/${module}.rs`, import.meta.url), "utf8");
    if (!existsSync(path) || readFileSync(path, "utf8") !== body) writeFileSync(path, body);
    patch(domain + "/mod.rs", anchor, anchor + "\n" + visibility + "mod orbit;");
  }
  install("undo", "review_undo", "mod changes;");
  install("decks", "daily_progress", "mod stats;", "pub ");
  patch(
    "collection/mod.rs",
    "pub struct CollectionState {",
    `pub struct CollectionState {
    pub(crate) orbit_capture: Option<fn(&rusqlite::Connection) -> rusqlite::Result<()>>,`,
  );
  // The ordinary path supplies a no-op. For an identified grade, the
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
                    receipt(&self.storage.db, self.undo_status().last_step)?;
                }
                // then commit`,
    "                if let Some(capture) = self.state.orbit_capture",
  );
  // CardStats lazily caches a timestamp outside Anki's transaction. On
  // a replica the next unrelated save would claim that card's schedule.
  // Keep computing the same value, but leave the row for an actual grade.
  patch(
    "stats/card.rs",
    "            self.storage.update_card(&new_card)?;",
    `            if self.state.orbit_capture.is_none() {
                self.storage.update_card(&new_card)?;
            }`,
  );
  patch(
    "backend/mod.rs",
    "    pub fn i18n(&self)",
    `    pub fn orbit_access(
        &self,
        capture: Option<fn(&rusqlite::Connection) -> rusqlite::Result<()>>,
        may_refresh: bool,
        work: impl FnOnce(&rusqlite::Connection) -> std::result::Result<(serde_json::Value, bool), String>,
    ) -> std::result::Result<serde_json::Value, String> {
        let mut guard = self.col.lock().map_err(|_| "Collection unavailable")?;
        let col = guard.as_mut().ok_or("Collection closed")?;
        let before = may_refresh.then(|| col.orbit_review_decks());
        let (mut value, refresh) = work(&col.storage.db)?;
        if capture.is_some() { col.state.orbit_capture = capture; }
        if refresh {
            col.orbit_after_sync(before.unwrap_or_default(), &mut value);
        }
        Ok(value)
    }

    // Hold the same collection lock across lookup, native scheduling
    // and receipt creation. A matching retry never enters the scheduler.
    pub fn orbit_grade(
        &self,
        answer: anki_proto::scheduler::CardAnswer,
        lookup: impl FnOnce(&rusqlite::Connection) -> rusqlite::Result<Option<serde_json::Value>>,
        save: impl FnOnce(&rusqlite::Connection, usize) -> rusqlite::Result<serde_json::Value>,
    ) -> std::result::Result<serde_json::Value, String> {
        self.with_col(|col| {
            if let Some(result) = lookup(&col.storage.db)? {
                return Ok(result);
            }
            let mut result = serde_json::Value::Null;
            col.orbit_transact(Some(Op::AnswerCard),
                |col| col.answer_card_inner(&mut answer.into()),
                |db, step| {
                    result = save(db, step)?;
                    Ok(())
                },
            )?;
            Ok(result)
        }).map_err(|e| e.to_string())
    }

    pub fn orbit_review_steps(&self) -> std::result::Result<Vec<usize>, String> {
        self.with_col(|col| Ok(col.orbit_review_steps())).map_err(|e| e.to_string())
    }

    pub fn i18n(&self)`,
    "    pub fn orbit_access",
  );
}
