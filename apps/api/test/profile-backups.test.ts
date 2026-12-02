import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Call, Commands } from "@orbit/contracts";
import { listProfileBackups, resolveProfileBackup } from "../src/profile-backups.ts";
import { inspectProfileBackup } from "../src/inspect-backup.ts";

test("backup inventory orders regular archives and binds inspection to the selected file and collection", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "orbit-backup-files-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  let location = { folder, profile: "One", collectionId: "original" };
  const summary = {
    current: { notes: 2, cards: 3, reviews: 4, decks: 1 },
    retention: { daily: 4, weekly: 3, monthly: 2, minimumMinutes: 10 },
  };
  const call: Call = async (command, input) => {
    if (command === "backupLocation") return location as Commands[typeof command]["output"];
    assert.equal(command, "backupSummary");
    assert.deepEqual(input, { profile: location.profile, collectionId: location.collectionId });
    return summary as Commands[typeof command]["output"];
  };
  const older = join(folder, "old.colpkg");
  const selected = join(folder, "a.colpkg");
  await writeFile(older, "old");
  await writeFile(selected, "sample");
  await writeFile(join(folder, "b.colpkg"), "second");
  await mkdir(join(folder, "folder.colpkg"));
  await writeFile(join(folder, "unrelated.txt"), "");
  await symlink(selected, join(folder, "link.colpkg"));
  await utimes(older, 10, 10);
  for (const name of ["a.colpkg", "b.colpkg"]) await utimes(join(folder, name), 20, 20);
  const inventory = await listProfileBackups(call);
  assert.deepEqual(
    inventory.files.map((f) => f.name),
    ["b.colpkg", "a.colpkg", "old.colpkg"],
  );
  const file = inventory.files[1];
  assert.deepEqual(file, { id: file.id, name: "a.colpkg", modified: 20000, size: 6 });
  assert.match(file.id, /^[a-f0-9]{64}$/);
  const source = await resolveProfileBackup(call, file.id);
  assert.equal(source.path, selected);
  assert.equal(source.identity.ctimeNs, String((await lstat(selected, { bigint: true })).ctimeNs));
  await source.verify();
  await assert.rejects(inspectProfileBackup(call, file.id), /file format is not recognized/i);
  location = { ...location, collectionId: "reopened" };
  await assert.rejects(source.verify(), /no longer available/);
  const reopened = await resolveProfileBackup(call, file.id);
  await reopened.verify();
  location = { ...location, profile: "Two" };
  await assert.rejects(resolveProfileBackup(call, file.id), /no longer available/);
  location = { ...location, profile: "One" };
  await rename(selected, join(folder, "renamed.colpkg"));
  await symlink(older, selected);
  await assert.rejects(reopened.verify(), /no longer available/);
  await assert.rejects(resolveProfileBackup(call, file.id), /no longer available/);
});
