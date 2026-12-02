import { mkdtemp, mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { openCollection } from "@orbit/anki-core";
import { extractDatabase } from "../src/node/package/archive.ts";

// Generate into an explicit directory; never overwrite the shipped seeds implicitly.
const destination = process.argv[2];
if (!destination) throw Error("Usage: node native/generate-deck-seeds.ts OUTPUT_DIRECTORY");
await mkdir(resolve(destination), { recursive: true });
const scratch = await mkdtemp(join(tmpdir(), "orbit-deck-seeds-"));
try {
  const collection = openCollection(join(scratch, "source.anki2"), { create: true });
  try {
    for (const schema of [11, 18]) {
      const archive = join(scratch, `schema-${schema}.apkg`);
      collection.invoke("ExportAnkiPackage", {
        outPath: archive,
        options: {
          withScheduling: true,
          withDeckConfigs: true,
          withMedia: false,
          legacy: schema === 11,
        },
        limit: { noteIds: { noteIds: [] } },
      });
      const file = await open(archive, "r");
      const path = join(scratch, `schema-${schema}.anki2`);
      try {
        await extractDatabase(file, (await file.stat()).size, path, 16 * 1024 * 1024);
      } finally {
        await file.close();
      }
      const db = new DatabaseSync(path, { allowExtension: true });
      try {
        db.loadExtension(
          fileURLToPath(new URL(`../dist/orbit-unicase-${process.arch}.dylib`, import.meta.url)),
          "sqlite3_orbitunicase_init",
        );
        db.enableLoadExtension(false);
        if (schema === 18)
          db.exec(
            "DELETE FROM fields WHERE ntid NOT IN (SELECT id FROM notetypes); DELETE FROM templates WHERE ntid NOT IN (SELECT id FROM notetypes)",
          );
        db.exec("PRAGMA journal_mode=DELETE; VACUUM");
        if (db.prepare("SELECT ver FROM col").get()?.ver !== schema)
          throw Error("Unexpected seed schema");
        for (const table of ["notes", "cards", "revlog"])
          if (db.prepare(`SELECT count(*) AS total FROM ${table}`).get()?.total !== 0)
            throw Error(`Nonempty ${table}`);
        if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok")
          throw Error("Invalid seed");
      } finally {
        db.close();
      }
      const output = join(resolve(destination), `empty-deck-${schema}.anki2.gz`);
      await writeFile(output, gzipSync(await readFile(path)), { flag: "wx" });
      console.log(`Generated schema ${schema}: ${output}`);
    }
  } finally {
    collection.close();
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
