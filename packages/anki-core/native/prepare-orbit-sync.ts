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
  patch(
    "collection/transact.rs",
    "                // then commit",
    `                if let Some(capture) = self.state.orbit_capture {
                    capture(&self.storage.db)?;
                }
                // then commit`,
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
        let (value, refresh) = work(&col.storage.db)?;
        if capture.is_some() { col.state.orbit_capture = capture; }
        if refresh {
            col.clear_caches();
            col.clear_study_queues();
            col.orbit_refresh_undo(before.unwrap_or_default(), &value["changed"]);
            col.state.scheduler_info = None;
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
