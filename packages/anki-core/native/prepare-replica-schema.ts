// Anki can convert a collection before the host installs capture at
// open, or after it relinquishes the handle at close. Check the file
// itself at both boundaries. A connection flag would miss the first one.
export function prepareReplicaSchema(
  patch: (file: string, anchor: string, replacement: string) => void,
) {
  patch(
    "storage/sqlite.rs",
    "            storage.upgrade_to_latest_schema(ver, server)?;",
    `            storage.orbit_require_unpaired_schema()?;
            storage.upgrade_to_latest_schema(ver, server)?;`,
  );
  // Anki logs a storage error after taking the open collection. Check
  // first so a rejected conversion keeps the current owner usable.
  patch(
    "backend/collection.rs",
    "        let col_inner = guard.take().unwrap();",
    `        if input.downgrade_to_schema11 {
            guard.as_ref().unwrap().storage.orbit_require_unpaired_schema()?;
        }
        let col_inner = guard.take().unwrap();`,
  );
  // Other native paths can close the storage directly. A legacy export
  // reaches here on its sanitized temporary copy, never the live replica.
  patch(
    "storage/upgrades/mod.rs",
    "    fn downgrade_to_schema_11(&self) -> Result<()> {",
    `    fn downgrade_to_schema_11(&self) -> Result<()> {
        self.orbit_require_unpaired_schema()?;`,
  );
}
