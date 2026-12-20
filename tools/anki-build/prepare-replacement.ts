// The two native bridges share these service methods, including raw
// protobuf requests. A check in a UI command would miss other callers.
export function prepareReplacementGuards(
  patch: (file: string, anchor: string, replacement: string) => void,
) {
  const before = (anchor: string, guard: string) =>
    patch("backend/sync.rs", anchor, guard + "\n" + anchor);

  // Status can contact the network even when there's nothing to upload.
  // Normal sync holds the collection lock for the entire exchange.
  before(
    "        self.sync_status_inner(input)",
    "        self.with_col(|col| col.orbit_require_anki_sync())?;",
  );
  before(
    "            let sync_fut = col.normal_sync(auth.clone(), client.clone());",
    "            col.orbit_require_anki_sync()?;",
  );

  // Reject before cancelling other work or starting a background task.
  // Check again under the lock that hands the actual collection to Anki.
  // The worker may run after the original handle has been replaced.
  before(
    "        self.full_sync_inner(",
    "        self.with_col(|col| col.orbit_require_anki_sync())?;",
  );
  before(
    "        let col_inner = col.take().unwrap();",
    "        col.as_ref().unwrap().orbit_require_anki_sync()?;",
  );
  before(
    "        self.sync_media_in_background(auth, None)",
    "        self.with_col(|col| col.orbit_require_anki_sync())?;",
  );
  before(
    "            (col.media()?, col.new_progress_handler())",
    "            col.orbit_require_anki_sync()?;",
  );

  // Extraction has so far only written a temporary file. Inspect the
  // incoming image before Anki opens it for schema changes or installs
  // media, which can overwrite files before the final database rename.
  patch(
    "import_export/package/colpkg/import.rs",
    "    check_collection_and_mod_schema(tempfile.path())?;",
    `    Collection::orbit_check_restore(&col_path, target_media_folder, media_db, tempfile.path())?;
    check_collection_and_mod_schema(tempfile.path())?;`,
  );
}
