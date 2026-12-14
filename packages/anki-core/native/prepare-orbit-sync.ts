import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Keep the pinned core's transaction and exclusive collection ownership intact.
// The callback can fail the same savepoint as AnswerCard, Undo or a note edit.
export function prepareOrbitSync(source: string) {
  function patch(file: string, anchor: string, replacement: string) {
    const path = join(source, "rslib/src", file);
    const text = readFileSync(path, "utf8");
    if (text.includes(replacement)) return;
    if (text.split(anchor).length !== 2) throw Error("Orbit Sync patch mismatch in " + file);
    writeFileSync(path, text.replace(anchor, replacement));
  }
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
    `    pub fn orbit_access<T>(
        &self,
        capture: Option<fn(&rusqlite::Connection) -> rusqlite::Result<()>>,
        work: impl FnOnce(&rusqlite::Connection) -> std::result::Result<(T, bool), String>,
    ) -> std::result::Result<T, String> {
        let mut guard = self.col.lock().map_err(|_| "Collection unavailable")?;
        let col = guard.as_mut().ok_or("Collection closed")?;
        let (value, refresh) = work(&col.storage.db)?;
        if capture.is_some() { col.state.orbit_capture = capture; }
        if refresh {
            col.clear_caches();
            col.discard_undo_and_study_queues();
            col.state.scheduler_info = None;
        }
        Ok(value)
    }

    pub fn i18n(&self)`,
  );
}
