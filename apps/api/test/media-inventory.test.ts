import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Call, Commands } from "@orbit/contracts";
import { listMedia } from "../src/media-inventory.ts";

test("inventory includes only regular media, issues collection-scoped replacement versions and checks the profile", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-media-inventory-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const context = { directory, collectionId: "one", profile: "Primary" };
  const call: Call = async (command) => {
    assert.equal(command, "noteMediaContext");
    return context as Commands[typeof command]["output"];
  };
  const files = [
    ["a.AVIF", "Image"],
    ["b.wav", "Audio"],
    ["C.webm", "Video"],
    ["diagram.SVG", "SVG"],
    ["notes.txt", "Other"],
  ];
  for (const [name] of files) await writeFile(join(directory, name), "sample");
  await mkdir(join(directory, "subfolder"));
  await writeFile(join(directory, ".internal"), "");
  await symlink(join(directory, "notes.txt"), join(directory, "linked.txt"));
  await assert.rejects(listMedia(call, "Other"), /current profile/);
  const rows = await listMedia(call, context.profile);
  assert.deepEqual(
    rows.map(({ name, kind }) => [name, kind]),
    files,
  );
  const selected = rows[0];
  assert.equal(selected.size, 6);
  assert.match(selected.version, /^[a-f0-9]{64}$/);
  assert.deepEqual(await listMedia(call, context.profile), rows);
  context.collectionId = "reopened";
  assert.notEqual((await listMedia(call, context.profile))[0].version, selected.version);
  let calls = 0;
  const switched: Call = async (command) => {
    assert.equal(command, "noteMediaContext");
    return { ...context, collectionId: String(++calls) } as Commands[typeof command]["output"];
  };
  await assert.rejects(listMedia(switched, context.profile), /collection changed/);
});
