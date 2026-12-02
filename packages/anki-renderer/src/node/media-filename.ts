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
