import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Keep both entry points on Anki's normal archive writer, including its
// retention policy and media handling. Only the input database changes.
export function preparePortableArchives(
  source: string,
  patch: (file: string, anchor: string, replacement: string) => void,
) {
  const sql = readFileSync(
    new URL("../../packages/anki-core/native/patches/strip-replica.sql", import.meta.url),
    "utf8",
  );
  const target = join(source, "rslib/src/collection/strip-replica.sql");
  if (!existsSync(target) || readFileSync(target, "utf8") !== sql) writeFileSync(target, sql);

  patch(
    "collection/backup.rs",
    `            self.storage.checkpoint()?;
            let col_data = read_locked_db_file(&self.col_path)?;`,
    `            let col_data = if let Some(snapshot) = self.orbit_portable_snapshot(false)? {
                std::fs::read(snapshot)?
            } else {
                self.storage.checkpoint()?;
                read_locked_db_file(&self.col_path)?
            };`,
  );

  // The native export command consumes the collection. If we made a
  // copy, it has already been converted to the requested schema. Closing
  // the original with V11 here would downgrade the live profile too.
  patch(
    "import_export/package/colpkg/export.rs",
    "        let src_path = self.col_path.clone();",
    `        let snapshot = self.orbit_portable_snapshot(legacy)?;
        let src_path = snapshot.as_deref().unwrap_or(&self.col_path).to_owned();`,
  );
  patch(
    "import_export/package/colpkg/export.rs",
    `        self.close(Some(if legacy {
            SchemaVersion::V11
        } else {
            SchemaVersion::V18
        }))?;`,
    `        self.close(if snapshot.is_some() {
            None
        } else if legacy {
            Some(SchemaVersion::V11)
        } else {
            Some(SchemaVersion::V18)
        })?;`,
  );
}
