function truncateUtf8(input: string, bytes: number) {
  let length = 0;
  let result = "";
  for (const char of input) {
    length += Buffer.byteLength(char);
    if (length > bytes) break;
    result += char;
  }
  return result;
}

function splitFilename(name: string, limit: number) {
  const dot = name.lastIndexOf(".");
  const ext = dot < 0 ? "" : truncateUtf8(name.slice(dot + 1), 10);
  const stem = truncateUtf8(
    dot < 0 ? name : name.slice(0, dot),
    limit - Buffer.byteLength(ext) - 2,
  );
  return { stem, ext };
}

export function hashedMediaFilename(name: string, sha1: string) {
  const { stem, ext } = splitFilename(name, 120 - 41);
  return stem + "-" + sha1 + "." + ext;
}

// Two offline editors can both see an empty directory. Reserve the
// content suffix before shortening the stem, or long names could lose
// the only part that distinguishes those files. Anki limits names in
// UTF-8 bytes. The media scanner also skips names starting with a dot.
export function contentMediaFilename(normalized: string, digest: string) {
  const name = normalizeMediaFilename(normalized.toLowerCase()).replace(/^\.+/, "");
  const suffix = "-" + digest.slice(0, 32);
  // A user can pick a file previously exported by Orbit. Recognize the
  // suffix before shortening the stem so another round trip is stable.
  const dot = name.lastIndexOf(".");
  const original = dot < 0 ? name : name.slice(0, dot);
  if (original.endsWith(suffix)) return name;
  const { stem, ext } = splitFilename(name, 120 - suffix.length);
  const base = (stem || "file") + suffix;
  return ext ? base + "." + ext : base;
}

export function normalizeMediaFilename(name: string) {
  const nfc = name.normalize("NFC");
  let normalized = Array.from(nfc)
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 && code !== 127 && !/[[\]\\/<>:"|?*^\p{Cn}]/u.test(char);
    })
    .join("")
    .replaceAll("\u00a0", " ")
    .replace(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?=\.|$)/i, "$1_");
  if (/[. ]$/.test(normalized)) normalized += "_";
  if (Buffer.byteLength(normalized) > 120) {
    const { stem, ext } = splitFilename(normalized, 120);
    normalized = ext ? stem + "." + ext : stem;
    if (/[. ]$/.test(normalized)) normalized += "_";
  }
  if (!normalized) throw Error("Choose an Anki-compatible media filename: " + name);
  return normalized;
}
