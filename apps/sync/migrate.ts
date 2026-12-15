// Choosing a local snapshot never connects to a server. The after-sync
// choice checks Anki's status and leaves any full-sync decision in the app.
import { beginMigration, resumeMigration } from "./migration/journal.ts";

const [, , command, first, second, url, choice] = process.argv;
if (command === "commit" && first && second && process.argv.length === 5) {
  await resumeMigration(first, second);
  console.log(
    "Verified Orbit copy published under pair/. Keep backup/ private and separate from the relay.",
  );
} else {
  let root: string;
  if (
    command === "prepare" &&
    first &&
    second &&
    url &&
    process.argv.length === 7 &&
    (choice === "--use-local" || choice === "--after-sync")
  ) {
    root = second;
    await beginMigration(first, root, url, choice === "--use-local" ? "local" : "after-sync");
  } else if (command === "resume" && first && process.argv.length === 4) {
    root = first;
  } else
    throw Error(
      "Usage: migrate.ts prepare CLOSED_PROFILE NEW_ROOT RELAY_URL (--use-local | --after-sync) | resume ROOT | commit ROOT SEAL",
    );
  const report = await resumeMigration(root);
  console.log(JSON.stringify(report, null, 2));
  console.log(
    "Review this inventory. To publish, run node apps/sync/migrate.ts commit ROOT SEAL using the values above.",
  );
}
