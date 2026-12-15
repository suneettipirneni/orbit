import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  installCollection,
  recoverCollections,
  commitInstall,
  createRestoreStage,
} from "../src/collection-install.ts";

for (const interrupted of [true, false])
  test(
    "Restart after " + (interrupted ? "interrupted" : "completed") + " collection replacement",
    async (t) => {
      const base = await mkdtemp(join(tmpdir(), "orbit-file-install-"));
      t.after(() => rm(base, { recursive: true, force: true }));
      const folder = join(base, "Profile");
      await mkdir(join(folder, "collection.media"), { recursive: true });
      const stage = await createRestoreStage(folder);
      const incoming = join(stage, "incoming");
      await mkdir(join(incoming, "collection.media"), { recursive: true });
      for (const [location, content] of [
        [folder, "before"],
        [incoming, "after"],
      ]) {
        await writeFile(join(location, "collection.anki2"), content);
        await writeFile(join(location, "collection.media", "card.png"), content);
      }
      await writeFile(join(folder, "collection.media", "local.png"), "unchanged");
      await installCollection(folder, stage);
      if (!interrupted) await commitInstall(stage);
      await recoverCollections(base);
      assert.ok(!(await readdir(folder)).some((name) => name.startsWith(".orbit-restore-")));
      const result = interrupted ? "before" : "after";
      assert.equal(await readFile(join(folder, "collection.anki2"), "utf8"), result);
      assert.equal(await readFile(join(folder, "collection.media", "card.png"), "utf8"), result);
      assert.equal(
        await readFile(join(folder, "collection.media", "local.png"), "utf8"),
        "unchanged",
      );
    },
  );

test("restart discards an unpacked backup awaiting confirmation and preserves unrelated folders", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "orbit-restore-preview-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const profile = join(base, "Profile");
  await mkdir(profile);
  await writeFile(join(profile, "collection.anki2"), "current collection");
  const stage = await createRestoreStage(profile);
  await mkdir(join(stage, "incoming"));
  await writeFile(join(stage, "incoming/collection.anki2"), "backup");
  const other = await mkdtemp(join(profile, ".orbit-restore-"));
  await writeFile(join(other, "notes"), "keep");
  await recoverCollections(base);
  await recoverCollections(base);
  await assert.rejects(readdir(stage), { code: "ENOENT" });
  assert.equal(await readFile(join(other, "notes"), "utf8"), "keep");
  assert.equal(await readFile(join(profile, "collection.anki2"), "utf8"), "current collection");
});

test("a stale restore cannot roll back a newly paired profile on restart", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "orbit-restore-paired-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const folder = join(base, "Profile");
  await mkdir(folder);
  const stage = await createRestoreStage(folder);
  await mkdir(join(stage, "previous"));
  await writeFile(join(stage, "previous", "collection.anki2"), "old");
  await writeFile(
    join(stage, "restore-v1.json"),
    JSON.stringify({ hasMedia: false, withMedia: false }),
  );
  await writeFile(join(folder, "collection.anki2"), "offline grade");
  for (const marker of ["orbit-media", "orbit-sync.json"]) {
    const path = join(folder, marker);
    if (marker === "orbit-media") await mkdir(path);
    else await writeFile(path, "{}");
    await assert.rejects(installCollection(folder, stage), /Orbit Sync/);
    await assert.rejects(recoverCollections(base), /Orbit Sync/);
    assert.equal(await readFile(join(folder, "collection.anki2"), "utf8"), "offline grade");
    assert.equal(await readFile(join(stage, "previous", "collection.anki2"), "utf8"), "old");
    await rm(path, { recursive: true });
  }
});
