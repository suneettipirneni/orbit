import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const extension = fileURLToPath(
  import.meta.resolve(`@orbit/anki-core/unicase/orbit-unicase-${process.arch}.dylib`),
);

export function hasUnicaseExtension() {
  return process.platform === "darwin" && existsSync(extension);
}

export function loadUnicase(db: DatabaseSync) {
  try {
    db.loadExtension(extension, "sqlite3_orbitunicase_init");
  } finally {
    db.enableLoadExtension(false);
  }
}

export function readCaseFolds() {
  const folds = new URL(import.meta.resolve("@orbit/anki-core/unicase/folds"));
  return gunzipSync(readFileSync(folds)).toString("utf8").trimEnd().split("\n");
}
