// All profiles share the same media attribute scanner when rendering a
// card. Only paired profiles need the additional journal-aware rewrites.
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
  // The stock scanner can consume a quote as ordinary text, then
  // mistake an example inside alt=" src=example" for the image path.
  // Consume quoted attributes as units. Require whitespace before the
  // actual key so data-src cannot win over src during face preparation.
  patch(
    "text.rs",
    String.raw`                [^>]
            |
                "[^"]+?"
            |
                '[^']+?'
            )+?`,
    String.raw`                [^>"']
            |
                "[^"]*"
            |
                '[^']*'
            )*?`,
  );
  patch("text.rs", String.raw`\b(?:src|data)\b=`, String.raw`\s(?:src|data)\s*=\s*`);
  // Encoding one URL must never change the label or caption if it
  // happens to contain the same characters as the filename.
  patch(
    "text.rs",
    "            full.replace(fname, &transform(fname))",
    `            let start = fname.as_ptr() as usize - full.as_ptr() as usize;
            let mut encoded = full.to_owned();
            encoded.replace_range(start..start + fname.len(), &transform(fname));
            encoded`,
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
