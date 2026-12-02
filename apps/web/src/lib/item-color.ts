// Related decks and nested tags share the color of their top-level name.
const tones = ["iris", "lagoon", "rose", "indigo", "amber", "teal", "berry"] as const;
export function itemColor(path: string) {
  const root = path.split("::")[0].normalize("NFC").toLowerCase();
  let hash = 0;
  for (const char of root) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return tones[hash % tones.length];
}

export function fieldColor(name: string) {
  switch (name.toLowerCase()) {
    case "front":
      return "indigo";
    case "back":
      return "teal";
    default:
      return itemColor(name);
  }
}
