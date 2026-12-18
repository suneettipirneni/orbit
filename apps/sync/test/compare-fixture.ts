import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { openCollection, type CoreCollection } from "@orbit/anki-core";
import { answer } from "./fixture.ts";

export function add(db: CoreCollection, prompt: string, deckId = 1) {
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = [prompt, "Answer"];
  db.invoke("AddNote", { note, deckId });
  const [[id, nid]] = db.query("SELECT id,nid FROM cards ORDER BY id DESC LIMIT 1");
  return { card: Number(id), note: Number(nid) };
}

export function copies(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "orbit-existing-"));
  const cleanup: (() => void | Promise<void>)[] = [];
  t.after(async () => {
    for (const close of cleanup.reverse()) await close();
    rmSync(root, { force: true, recursive: true });
  });
  const first = join(root, "A", "collection.anki2");
  const second = join(root, "B", "collection.anki2");
  const time = Date.now() - 60000;
  {
    using db = openCollection(first, { create: true });
    const original = add(db, "Original");
    add(db, "Shared");
    answer(db, original.card, "EASY", time, 1300);
  }
  mkdirSync(join(root, "B"));
  copyFileSync(first, second);
  return { root, first, second, time, cleanup, output: join(root, "unique.apkg") };
}
