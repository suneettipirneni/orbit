import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "../../packages/anki-core/src/index.ts";
import { setup } from "./setup.ts";

// Measure the local savepoint, excluding fixture writes, network time,
// and background packet creation. Repeat with the same attachments so
// an optimization for typing is distinguishable from the first save.
function sample(count: number, size: number) {
  const root = mkdtempSync(join(tmpdir(), "orbit-attachment-bench-"));
  try {
    const { mac, config } = setup(join(root, "sandbox"));
    using db = openCollection(join(mac, "collection.anki2"));
    db.invoke("OrbitSync", { action: "enable", key: config.key });
    const [[nid]] = db.query("SELECT min(id) FROM notes");
    const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
    const names = Array.from({ length: count }, (_, i) => "image-" + i + ".png");
    const fields = names.map((name) => `<img src="${name}">`).join("");
    const first: number[] = [],
      repeat: number[] = [];
    for (let i = 0; i < 5; i++) {
      for (const name of names) writeFileSync(join(db.mediaDirectory, name), randomBytes(size));
      for (let j = 0; j < 3; j++) {
        note.fields = ["Question " + i + "." + j, fields];
        const start = performance.now();
        db.invoke("UpdateNotes", { notes: [note] });
        (j ? repeat : first).push(performance.now() - start);
      }
    }
    assert.equal(db.query("SELECT count(*) FROM orbit_media_jobs")[0][0], count * 5);
    const median = (values: number[]) =>
      +values.sort((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(2);
    return { count, size, firstMs: median(first), repeatMs: median(repeat) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
for (const [count, size] of [
  [1, 8192],
  [1, 1024 * 1024],
  [1, 8 * 1024 * 1024],
  [70, 8192],
])
  console.log(sample(count, size));
