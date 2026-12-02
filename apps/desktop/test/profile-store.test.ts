import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listProfiles, profileName, profileStore } from "../src/profile-store.ts";

test("profile names reject traversal, reserved names and invisible separators", () => {
  for (const name of [
    "",
    ".hidden",
    "../outside",
    "a/b",
    "a\\b",
    "CON",
    "nul.txt",
    "x\nY",
    "x.",
    "a".repeat(81),
  ])
    assert.throws(() => profileName(name), name);
  assert.equal(profileName("  日本語  "), "日本語");
  assert.equal(profileName("Cafe\u0301"), "Café");
});

test("profiles preserve media and settings through rename and recoverable removal", async () => {
  const base = await mkdtemp(join(tmpdir(), "orbit-profile-store-"));
  try {
    const trash = join(base, ".trash");
    await mkdir(trash);
    const store = profileStore(
      base,
      () => "Primary",
      (file) => writeFile(file, "test collection"),
      (folder) => rename(folder, join(trash, "removed")),
    );
    await store.create("Primary");
    await store.create("Languages");
    await writeFile(join(base, "Languages", "orbit-card-network.json"), '{"domains":[]}');
    await mkdir(join(base, "Languages", "collection.media"));
    await writeFile(join(base, "Languages", "collection.media", "sound.wav"), "test media");
    assert.equal(await store.rename("Languages", "日本語"), "日本語");
    assert.equal(
      await readFile(join(base, "日本語", "collection.media", "sound.wav"), "utf8"),
      "test media",
    );
    await assert.rejects(store.rename("Primary", "Other"), /Switch to another/);
    await assert.rejects(store.remove("Primary"), /Switch to another/);
    await store.remove("日本語");
    assert.deepEqual(await store.list(), ["Primary"]);
    assert.equal(
      await readFile(join(trash, "removed", "orbit-card-network.json"), "utf8"),
      '{"domains":[]}',
    );
    assert.equal(
      await readFile(join(trash, "removed", "collection.anki2"), "utf8"),
      "test collection",
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("profile collisions, symlinks and failed initialization do not overwrite existing data", async () => {
  const base = await mkdtemp(join(tmpdir(), "orbit-profile-store-"));
  try {
    const store = profileStore(
      base,
      () => "Primary",
      (file) => writeFile(file, "original"),
      async () => {
        throw Error("Trash unavailable");
      },
    );
    await store.create("Primary");
    const results = await Promise.allSettled([store.create("Second"), store.create("second")]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    await assert.rejects(store.rename("Second", "PRIMARY"), /already exists/);
    await assert.rejects(store.remove("Second"), /Trash unavailable/);
    assert.equal(await readFile(join(base, "Second", "collection.anki2"), "utf8"), "original");
    await symlink(join(base, "Second"), join(base, "Alias"));
    assert.deepEqual(await listProfiles(base), ["Primary", "Second"]);
    await assert.rejects(store.remove("Alias"), /no longer available/);
    const broken = profileStore(
      base,
      () => "Primary",
      async (file) => {
        await writeFile(file, "partial");
        throw Error("Initialization failed");
      },
      async () => {},
    );
    await assert.rejects(broken.create("Broken"), /Initialization failed/);
    assert.deepEqual(await store.list(), ["Primary", "Second"]);
    await store.create("Broken");
    assert.ok((await store.list()).includes("Broken"));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
