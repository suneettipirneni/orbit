// A URL in card HTML and a filename in an Anki sound tag use different
// rules. Decode the URL once. A literal percent sign in a sound filename
// must survive. The collection stores flat filenames on each device.
//
//   <img src="a%20b.png">  -> a b.png     -> media:a b.png
//   [sound:a%20b.mp3]      -> a%20b.mp3   -> media:a%20b.mp3
//
// This is a hint for a local availability check. Hosts still validate
// each name independently before touching the filesystem. A web link,
// data URL or nested path must never trigger a download from this code.

function local(name: string) {
  return name && name !== "." && name !== ".." && !/[/:\\\0]/.test(name);
}

function* references(html: string) {
  const refs =
    /\[sound:([^\]]+)\]|<(?:img|audio|video|source|object)\b[^>]*?\s(?:src|data)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  for (const [, sound, double, single, bare] of html.matchAll(refs)) {
    const raw = (sound ?? double ?? single ?? bare).replaceAll("&amp;", "&");
    if (!local(raw)) continue;
    let name = raw;
    if (!sound) {
      // Fragments and query parameters describe a URL, not its disk name.
      name = raw.split(/[?#]/, 1)[0];
      try {
        name = decodeURIComponent(name);
      } catch {
        // Some collections use a literal percent sign in an image URL.
      }
    }
    if (local(name)) yield { raw, name };
  }
}

// Some renderers extract audio into a playlist before React sees the
// HTML. Include those files too, but only for sides already shown.
export function reviewMediaNames(html: string, audio: readonly string[] = []) {
  const names = new Set<string>();
  for (const { name } of references(html)) names.add(name);
  for (const file of audio) if (local(file)) names.add(file);
  return [...names];
}

// A subscription can listen for both spellings. Checking both as if
// they were two required files would leave a permanent missing-file
// warning for every encoded space.
export function mediaKeys(html: string) {
  const keys = new Set<string>();
  for (const { raw, name } of references(html)) {
    keys.add("media:" + raw);
    keys.add("media:" + name);
  }
  return keys;
}
