// Unpaired profiles retain ordinary Anki imports. Paired profiles bind
// note fields and template resources to the bytes shipped in the archive.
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
  // Separate anchors keep the migration idempotent on a previously
  // prepared source tree as well as a fresh extraction.
  copyModule(domain, "template_media", "orbit_templates.rs");
  patch(
    file,
    "use std::fs::File;",
    '#[path = "orbit_templates.rs"]\nmod orbit_templates;\nuse std::fs::File;',
  );
  patch(
    file,
    "            media_entries,",
    "            media_entries,\n            &mut self.data.notetypes,",
  );
  patch(
    file,
    "    media_entries: Vec<SafeMediaEntry>,",
    "    media_entries: Vec<SafeMediaEntry>,\n    models: &mut [Notetype],",
  );
  patch(
    file,
    "    for mut entry in media_entries {",
    `    let templates = orbit_target.map(|_| orbit_templates::collect(models));
    for mut entry in media_entries {`,
  );
  patch(
    file,
    "        if entry.is_static() {",
    `        if entry.is_static() && !templates.as_ref().is_some_and(|names| names.contains(&entry.name)) {`,
  );
  patch(
    file,
    "    Ok(media_map)",
    `    if templates.is_some() {
        orbit_templates::rewrite(models, &mut media_map);
    }
    Ok(media_map)`,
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
  // Resolve stylesheet dependencies before Anki skips static files.
  // Keep the original loop anchor intact on subsequent cached builds.
  copyModule(domain, "stylesheet_media", "orbit_styles.rs");
  const map = "#[derive(Debug, Default)]\npub(super) struct MediaUseMap {";
  patch(
    file,
    map,
    '#[path = "orbit_styles.rs"]\nmod orbit_styles;\n' +
      map +
      "\n    styles: HashMap<String, String>,",
  );
  const roots = "    let templates = orbit_target.map(|_| orbit_templates::collect(models));";
  patch(
    file,
    roots,
    `    let media_entries = if let Some((folder, compressed)) = orbit_target {
        orbit_styles::prepare(media_entries, models, archive, folder, compressed, &mut media_map)?
    } else {
        media_entries
    };
` + roots,
  );
  // Dynamic references need their final names before a stylesheet can
  // refer to one of the same files. Keep this patch after the CSS hook
  // so the preparation step works on both warm and fresh source trees.
  copyModule(domain, "dynamic_media", "orbit_dynamic.rs");
  const styles = "    let media_entries = if let Some((folder, compressed)) = orbit_target {";
  patch(
    file,
    styles,
    "    let media_entries = if let Some((folder, compressed)) = orbit_target {\n        orbit_dynamic::prepare(media_entries, models, archive, folder, compressed, &mut media_map)?\n    } else { media_entries };\n" +
      styles,
  );
  patch(file, "use std::mem;", '#[path = "orbit_dynamic.rs"]\nmod orbit_dynamic;\nuse std::mem;');
  const copy = "        let mut copier = MediaCopier::new(false);";
  patch(file, copy, copy + "\n        let styles = mem::take(&mut media_map.styles);");
  const write = `                entry.copy_and_ensure_sha1_set(
                    &mut self.archive,
                    &self.target_col.media_folder,
                    &mut copier,
                    self.meta.zstd_compressed(),
                )?;`;
  patch(
    file,
    write,
    `                if let Some(css) = styles.get(&entry.name) {
                    orbit_styles::install(entry, css, &self.target_col.media_folder, &mut copier)?;
                } else {
` +
      write +
      "\n                }",
  );
}
