import type { CreationOptions } from "@orbit/contracts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { python, root, startEngine } from "@orbit/collection/test-engine";
import { listen } from "../src/server.ts";

test("note attachments round-trip through Orbit HTTP, Anki filenames and an exported deck", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-attachments-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "author.anki2");
  const engine = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [path]);
  try {
    const server = await listen(engine.call, false);
    try {
      const url = new URL(server.url);
      const headers = { authorization: "Bearer " + url.hash.slice(1) };
      const rpc = (command: string, input: object) =>
        fetch(url.origin + "/api", {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify({ command, input }),
        });
      const media = (name: string, data?: string) =>
        fetch(url.origin + "/note-media?" + new URLSearchParams({ name }), {
          headers,
          method: data === undefined ? "GET" : "POST",
          body: data,
        });
      for (const command of ["noteMediaContext", "chooseMediaFile"])
        assert.equal((await rpc(command, { path, name: "test.wav" })).status, 400);

      const png = await readFile(join(root, "apps/desktop/test/fixtures/lunar-phases.png"));
      const data = png.toString("base64");
      const image = await (await rpc("noteImage", { name: "moon", data })).json();
      assert.equal(image.name, "moon.png");
      assert.deepEqual(await (await rpc("noteImage", image)).json(), {
        url: "data:image/png;base64," + data,
      });
      const longName = "観測".repeat(60) + ".png";
      const normalized = await (await rpc("noteImage", { name: longName, data })).json();
      assert.match(normalized.name, /^観測.*\.png$/);
      assert.deepEqual(await (await rpc("noteImage", normalized)).json(), {
        url: "data:image/png;base64," + data,
      });
      for (const payload of [data + "!", Buffer.from("<svg/>").toString("base64")])
        assert.equal((await rpc("noteImage", { name: "image", data: payload })).status, 400);

      const context = await engine.call("noteMediaContext", {});
      await symlink(path, join(context.directory, "linked.wav"));
      await writeFile(join(context.directory, "huge.png"), png);
      await truncate(join(context.directory, "huge.png"), 8 * 1024 * 1024 + 1);
      assert.equal((await rpc("noteImage", { name: "huge.png" })).status, 400);
      for (const name of ["../missing.wav", "linked.wav", "unknown.wav", "review.html"])
        assert.equal((await media(name)).status, 400);

      const name = "听 & repeat.wav";
      assert.equal((await media(name, "")).status, 400);
      assert.deepEqual(await (await media(name, "first")).json(), { name });
      const stored = await (await media(name, "second")).json();
      assert.notEqual(stored.name, name);
      assert.deepEqual(await (await media(name, "second")).json(), stored);
      const audio = await media(stored.name);
      assert.equal(audio.headers.get("content-type"), "audio/wav");
      assert.equal(await audio.text(), "second");
      const { guid, models } = (await (await rpc("creationOptions", {})).json()) as CreationOptions;
      const model = models.find((model) => model.name === "Basic")!;
      await engine.call("createNote", {
        guid,
        modelId: model.id,
        deckId: 1,
        names: model.fields.map((f) => f.name),
        fields: ["Listen", "[sound:" + stored.name.replaceAll("&", "&amp;") + "]"],
        tags: "",
      });
    } finally {
      await server.close();
    }
  } finally {
    engine.close();
    await engine.closed;
  }
  execFileSync(python, [join(import.meta.dirname, "fixtures/verify-attachment-package.py"), path]);
});
