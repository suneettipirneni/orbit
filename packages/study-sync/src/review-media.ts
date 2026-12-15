import { attachmentReferences, localFile } from "./attachment-references.ts";

// A URL in card HTML and a filename in a sound tag have different rules.
//
//   <img src="a%20b.png?size=1/2">  -> a b.png
//   [sound:a%20b.mp3]               -> a%20b.mp3
//
// Split the URL before decoding. A slash inside a query is harmless,
// but a percent-encoded slash in the path still disqualifies the file.
export function reviewMedia(faces: readonly string[], audio: readonly string[] = []) {
  const files = new Set<string>();
  const keys = new Set<string>();
  function add(name: string, raw = name) {
    if (!localFile(name)) return;
    files.add(name);
    // Subscribe to either spelling. Only the decoded file needs to
    // exist on disk for a timed grade to proceed.
    keys.add("media:" + raw);
    keys.add("media:" + name);
  }
  // Each side renders independently. An unclosed comment on the
  // question must never hide a missing recording on the answer.
  for (const html of faces) for (const { name, raw } of attachmentReferences(html)) add(name, raw);
  // Renderers can extract audio into a playlist before React sees the HTML.
  for (const file of audio) add(file);
  return { names: [...files], keys };
}

export function reviewMediaNames(html: string, audio: readonly string[] = []) {
  return reviewMedia([html], audio).names;
}

export function mediaKeys(html: string) {
  return reviewMedia([html]).keys;
}
