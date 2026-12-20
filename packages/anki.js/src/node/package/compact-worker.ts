import { parentPort, workerData } from "node:worker_threads";
import init from "@sqlite.org/sqlite-wasm";
import { registerAnkiCollation } from "./wasm-collation.ts";
import { snapshotVfs } from "./snapshot-vfs.ts";

const sqlite = await init();
const files = snapshotVfs(sqlite, workerData.source, workerData.folder);
try {
  const db = new sqlite.oo1.DB("file:" + files.input + "?immutable=1", "r", files.name);
  try {
    registerAnkiCollation(sqlite, db);
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA temp_store=FILE");
    db.exec({ sql: "VACUUM INTO ?", bind: [files.output] });
  } finally {
    db.close();
  }
} catch (error) {
  throw files.error() ?? error;
} finally {
  files.close();
}
parentPort!.postMessage(true);
