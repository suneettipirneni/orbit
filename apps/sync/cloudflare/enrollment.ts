// Export the public, signed bootstrap from a fresh enrollment. Refuse a
// live registry since copying its original grants could undo revocations.
import { DatabaseSync } from "node:sqlite";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function enrollment(relay: string) {
  if (["stream.sqlite", "media.sqlite"].some((file) => existsSync(join(relay, file))))
    throw Error("Use a fresh, unstarted enrollment.");
  using db = new DatabaseSync(join(relay, "access.sqlite"), { readOnly: true });
  db.exec("PRAGMA trusted_schema=OFF");
  if (db.prepare("SELECT name FROM sqlite_master WHERE name IN ('orbit_binding','grants')").get())
    throw Error("Use an unbound bootstrap.");
  const root = db.prepare("SELECT generation FROM membership_root WHERE singleton=1").get();
  const grants = db
    .prepare(
      "SELECT verifier,role,client,delegate,signature FROM bootstrap JOIN certificates USING(verifier) WHERE issuer=''",
    )
    .all();
  if (!root || grants.length !== db.prepare("SELECT count(*) n FROM bootstrap").get()?.n)
    throw Error("Incomplete signed bootstrap.");
  return JSON.stringify({ generation: root.generation, grants });
}

if (import.meta.main)
  writeFileSync(process.argv[3], enrollment(process.argv[2]), { flag: "wx", mode: 0o600 });
