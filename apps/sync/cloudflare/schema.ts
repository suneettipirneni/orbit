// Generate SQL from the pinned Better Auth plugins using Node at build time.
// Workers have SQLite through storage.sql, not node:sqlite or a filesystem.
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";
import { getMigrations } from "better-auth/db/migration";
import { createAuth } from "../accounts/handler.ts";

using db = new DatabaseSync(":memory:");
const auth = createAuth(db, new URL("https://example.org"), crypto.randomUUID());
await (await getMigrations(auth.options)).runMigrations();
const statements = db
  .prepare(
    "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
  )
  .all();
writeFileSync("dist/auth.json", JSON.stringify(statements.map((row) => row.sql)));
