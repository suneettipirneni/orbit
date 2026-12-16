// Export the public, signed bootstrap from a fresh enrollment. Refuse a
// live registry since copying its original grants could undo revocations.
import { DatabaseSync } from "node:sqlite";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function enrollment(relay: string, userId?: string, name = "My collection") {
  if (
    userId !== undefined &&
    (!/^[a-zA-Z0-9_-]{1,128}$/.test(userId) || !name.trim() || name.length > 80)
  )
    throw Error("Provide an account ID and a collection name of 1–80 characters.");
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
  return JSON.stringify({
    generation: root.generation,
    grants,
    ...(userId ? { userId, name } : {}),
  });
}

if (import.meta.main)
  writeFileSync(process.argv[3], enrollment(process.argv[2], process.argv[4], process.argv[5]), {
    flag: "wx",
    mode: 0o600,
  });
