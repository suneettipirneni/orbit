// Keep Anki's ordinary import path for local profiles and static assets.
// Template CSS can refer to _files by literal name outside note fields,
// so Anki's note reference rewriter cannot safely rename those files.
export function prepareImportMedia(
  patch: (file: string, anchor: string, replacement: string) => void,
  copyModule: (domain: string, module: string, filename: string) => void,
) {
  const domain = "import_export/package/apkg/import";
  const file = domain + "/media.rs";
  copyModule(domain, "import_media", "orbit_media.rs");
  patch(
    file,
    "use std::collections::HashMap;",
    '#[path = "orbit_media.rs"]\nmod orbit_media;\n\nuse std::collections::HashMap;',
  );
  patch(
    "media/files.rs",
    "fn split_and_truncate_filename(",
    "pub(crate) fn split_and_truncate_filename(",
  );
  patch(
    file,
    "            &existing_sha1s,",
    `            &existing_sha1s,
            self.target_col.state.orbit_capture.is_some().then_some((
                self.target_col.media_folder.as_path(),
                self.meta.zstd_compressed(),
            )),`,
  );
  patch(
    file,
    "    existing_sha1s: &Checksums,",
    `    existing_sha1s: &Checksums,
    orbit_target: Option<(&std::path::Path, bool)>,`,
  );
  const collision = "        } else if let Some(other_sha1) = existing_sha1s.get(&entry.name) {";
  patch(
    file,
    collision,
    `        } else if let Some((folder, compressed)) = orbit_target {
            let original = orbit_media::remap(&mut entry, archive, folder, compressed)?;
            media_map.add_checked(original, entry);
` + collision,
  );
}
