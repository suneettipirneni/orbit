import type { MediaFile, MediaKind } from "@orbit/contracts";
import type { KindFilter, MediaSort } from "./media-toolbar";

// Each listMedia response is an immutable snapshot. Build the lowercase
// index only if the user searches, and release it with the snapshot.
const names = new WeakMap<MediaFile[], string[]>();

export function filterMedia(files: MediaFile[], kind: KindFilter, query: string, sort: MediaSort) {
  const term = query.toLowerCase();
  let filtered = files;
  if (term) {
    let index = names.get(files);
    if (!index) {
      index = files.map((file) => file.name.toLowerCase());
      names.set(files, index);
    }
    const keys = index;
    filtered = files.filter(
      (file, i) => (kind === "All" || file.kind === kind) && keys[i].includes(term),
    );
  } else if (kind !== "All") {
    filtered = files.filter((file) => file.kind === kind);
  }
  if (sort === "name") return filtered;
  if (filtered === files) filtered = files.slice();
  return filtered.sort((a, b) => (sort === "size" ? b.size - a.size : b.modified - a.modified));
}

export function mediaCounts(files: MediaFile[]) {
  const counts: Record<MediaKind, number> = { Image: 0, SVG: 0, Audio: 0, Video: 0, Other: 0 };
  for (const file of files) counts[file.kind]++;
  return { ...counts, All: files.length };
}
