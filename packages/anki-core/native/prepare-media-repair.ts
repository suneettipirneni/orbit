// Install the two halves of a single change to the pinned Anki media
// checker. The checker knows the exact old -> new names. The service
// knows when the note transaction has committed. Keeping that map on
// the call stack means a rollback cannot leak cleanup into a later save.
export function prepareMediaRepair(
  patch: (file: string, anchor: string, replacement: string) => void,
) {
  patch(
    "media/check.rs",
    "        // remove the original file",
    `        // The paired service retires these names only after commit.
        if self.col.state.orbit_capture.is_some() {
            return Ok(fname);
        }

        // remove the original file`,
  );
  patch(
    "media/service.rs",
    `        self.transact_no_undo(|col| {
            let mut checker = col.media_checker()?;`,
    `        let mut renamed = None;
        let report = self.transact_no_undo(|col| {
            let mut checker = col.media_checker()?;`,
  );
  patch(
    "media/service.rs",
    "            Ok(CheckMediaResponse {",
    `            if col.state.orbit_capture.is_some() {
                renamed = Some(output.renamed);
            }
            Ok(CheckMediaResponse {`,
  );
  patch(
    "media/service.rs",
    `                have_trash: output.trash_count > 0,
            })
        })`,
    `                have_trash: output.trash_count > 0,
            })
        })?;
        // A caller can own an outer transaction. Releasing a nested
        // savepoint does not guarantee the caller will commit.
        if self.storage.db.is_autocommit() {
            if let Some(names) = renamed {
                super::orbit::retire_originals(&self.media_folder, names);
            }
        }
        Ok(report)`,
  );
}
