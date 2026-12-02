import { execFileSync } from "node:child_process";
import { python } from "../../collection/test/legacy-engine.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import { inspectAnkiPackage } from "../src/node/index.ts";

const archive = join(import.meta.dirname, "fixtures/anki-2.1.49/media.apkg");

test("selected archives accept their exact change time or Windows creation time", async () => {
  const file = await stat(archive, { bigint: true });
  const fields = {
    dev: String(file.dev),
    ino: String(file.ino),
    size: String(file.size),
    mtimeNs: String(file.mtimeNs),
  };
  for (const clock of ["ctimeNs", "birthtimeNs"] as const) {
    const expected = (time: bigint) =>
      clock === "birthtimeNs"
        ? { ...fields, birthtimeNs: String(time) }
        : { ...fields, ctimeNs: String(time) };
    assert.equal(
      (await inspectAnkiPackage(archive, { expectedFile: expected(file[clock]) })).counts.notes,
      1,
    );
    await assert.rejects(
      inspectAnkiPackage(archive, { expectedFile: expected(file[clock] + 1n) }),
      /changed/,
    );
  }
});

test("Node reads an Anki 2.1.49 archive directly and enforces the unpacked database limit", async () => {
  assert.deepEqual(await inspectAnkiPackage(archive), {
    version: 1,
    mediaFiles: 1,
    counts: { decks: 1, cards: 1, notes: 1, reviews: 0 },
  });
  await assert.rejects(inspectAnkiPackage(archive, { maxDatabaseBytes: 1024 }), /size limit/);
  await assert.rejects(
    inspectAnkiPackage(archive, {
      expectedFile: { dev: "0", ino: "0", size: "0", mtimeNs: "0", ctimeNs: "0" },
    }),
    /changed/,
  );
});

test("metadata selects the actual collection and rejects a future version with a legacy placeholder", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-package-version-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const version of [3, 4]) {
    const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
    await zip.add("meta", new Uint8ArrayReader(new Uint8Array([8, version])));
    await zip.add("collection.anki2", new Uint8ArrayReader(new Uint8Array()));
    const file = join(dir, version + ".apkg");
    await writeFile(file, await zip.close());
    await assert.rejects(
      inspectAnkiPackage(file),
      version === 3 ? /missing its collection/ : /Unsupported Anki package version/,
    );
  }
});

test("full collection backups preserve deck, sibling card, graded review and media counts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-inspect-backup-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  execFileSync(python, [join(import.meta.dirname, "fixtures/collection-packages.py"), dir]);
  for (const name of ["legacy", "modern"]) {
    const report = await inspectAnkiPackage(join(dir, name + ".colpkg"));
    assert.deepEqual(report.counts, { decks: 2, notes: 1, cards: 2, reviews: 1 });
    assert.equal(report.mediaFiles, 1);
  }
});
