// Build against Anki's own capture grammar. Only paired profiles change
// import and repair behavior. Local profiles keep the pinned Anki path.
export function prepareFieldMedia(
  patch: (file: string, anchor: string, replacement: string) => void,
  copyModule: (domain: string, module: string, filename: string) => void,
) {
  // Reuse Anki's tokenizer so cleanup sees exactly the same conditional
  // sections, comments and alternate delimiters as the renderer.
  const tokens = "fn tokens(mut template: &str)";
  patch("template.rs", tokens, "pub " + tokens);
  copyModule("", "field_media", "orbit_paths.rs");
  patch(
    "text.rs",
    "use percent_encoding_iri::percent_decode_str;",
    '#[path = "orbit_paths.rs"]\npub mod orbit_paths;\nuse percent_encoding_iri::percent_decode_str;',
  );
  const notes = "import_export/package/apkg/import/notes.rs";
  const replace = "        replace_media_refs(field, |name| {";
  patch(
    notes,
    replace,
    `        if self.target_col.state.orbit_capture.is_some() {
            return crate::text::orbit_paths::rewrite(field, |name| {
                let key = safe_normalized_file_name(name).ok()?;
                let entry = self.media_map.use_entry(&key)?;
                (entry.name != name).then(|| entry.name.clone())
            });
        }
` + replace,
  );
  const check = "media/check.rs";
  patch(
    check,
    "            let mut fname = self.maybe_extract_inline_image(&media_ref.fname_decoded)?;",
    `            let url = self.col.state.orbit_capture.is_some()
                .then(|| crate::text::orbit_paths::path(&media_ref)).flatten();
            let mut fname = self.maybe_extract_inline_image(url.as_deref().unwrap_or(&media_ref.fname_decoded))?;`,
  );
  patch(
    check,
    "                field = rename_media_ref_in_field(field.as_ref(), &media_ref, new_name).into();",
    `                if url.is_some() {
                    let replacement = crate::text::orbit_paths::replacement(&media_ref, new_name, true);
                    let mut tag = media_ref.full_ref.to_string();
                    let start = media_ref.fname.as_ptr() as usize - media_ref.full_ref.as_ptr() as usize;
                    tag.replace_range(start..start+media_ref.fname.len(), &replacement);
                    field = field.replace(media_ref.full_ref, &tag).into();
                } else {
                    field = rename_media_ref_in_field(field.as_ref(), &media_ref, new_name).into();
                }`,
  );
}
