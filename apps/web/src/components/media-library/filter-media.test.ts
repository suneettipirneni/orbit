import assert from "node:assert/strict";
import test from "node:test";
import { filterMedia, mediaCounts } from "./filter-media.ts";

test("media filters preserve source order and search the latest snapshot", () => {
  const a = { name: "Étoile.png", kind: "Image", version: "a", size: 2, modified: 5 } as const;
  const b = { name: "Star.mp3", kind: "Audio", version: "b", size: 7, modified: 4 } as const;
  const c = { ...a, name: "STAR.png", modified: 8 };
  const files = [a, b, c];
  assert.deepEqual(mediaCounts(files), { All: 3, Image: 2, Audio: 1, Video: 0, SVG: 0, Other: 0 });
  assert.equal(filterMedia(files, "All", "", "name"), files);
  assert.deepEqual(filterMedia(files, "All", "", "size"), [b, a, c]);
  assert.deepEqual(filterMedia(files, "Image", "", "recent"), [c, a]);
  assert.deepEqual(filterMedia(files, "All", "éTO", "name"), [a]);
  assert.deepEqual(filterMedia(files, "Image", "Star", "name"), [c]);
  assert.deepEqual(filterMedia(files, "All", "star", "recent"), [c, b]);
  assert.deepEqual(filterMedia([c, a], "All", "star", "name"), [c]);
  assert.deepEqual(files, [a, b, c]);
});
