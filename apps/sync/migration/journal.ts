// Every completed phase owns a distinct path. A crash leaves either an
// incomplete private staging directory or a complete renamed directory.
// Only the final rename makes mac/, relay/ and join.orbit available at pair/.
//
//   request.json -> backup/ -> candidate/ -> verified.json -> pair/
//                       |           |             |
//                    reusable    reusable     user confirms seal
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile, lstat } from "node:fs/promises";
import { join, resolve, dirname, sep } from "node:path";
import { enroll } from "../enroll.ts";
import { endpoint, objectId } from "../pairing/format.ts";
import { tree } from "./files.ts";
import { verifyMigration } from "./verify.ts";

type Choice = "local" | "after-sync";
type Request = { source: string; url: string; choice: Choice; fingerprint: string };
const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));
async function exists(path: string) {
  return lstat(path).then(
    () => true,
    (e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
      return false;
    },
  );
}

export async function beginMigration(profile: string, target: string, url: string, choice: Choice) {
  const source = await realpath(profile);
  const root = resolve(target);
  const parent = await realpath(dirname(root));
  if (parent === source || parent.startsWith(source + sep))
    throw Error("Choose a new migration root outside the profile.");
  if (
    (await exists(join(source, "orbit-sync.json"))) ||
    (await exists(join(source, "orbit-media")))
  )
    throw Error("Choose an unpaired profile.");
  const request: Request = {
    source,
    url: endpoint(url).href,
    choice,
    fingerprint: await tree(source),
  };
  await mkdir(root, { mode: 0o700 });
  await writeFile(join(root, ".gitignore"), "*\n", { flag: "wx", mode: 0o600 });
  await writeFile(join(root, "request.json"), JSON.stringify(request), {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
}

// Never trust an unfinished workspace as the source of truth. Recheck
// the original and backup on resume and again before publishing. A new
// grade while reviewing the inventory requires a new migration.
export async function resumeMigration(root: string, commit?: string) {
  const request: Request = await json(join(root, "request.json"));
  const { source, choice, url, fingerprint } = request;
  if (
    !objectId.test(fingerprint) ||
    !["local", "after-sync"].includes(choice) ||
    endpoint(url).href !== url
  )
    throw Error("Invalid migration request.");
  const backup = join(root, "backup"),
    candidate = join(root, "candidate"),
    published = join(root, "pair"),
    review = join(root, "verified.json");
  if (await exists(published))
    throw Error("Migration already published. Keep the current paired copy.");
  if (commit !== undefined && (!objectId.test(commit) || !(await exists(review))))
    throw Error("Review the migration inventory before cutover.");
  const scratch = await mkdtemp(join(root, ".work-"));
  try {
    const working = join(scratch, "profile");
    if (!(await exists(backup))) {
      const copy = join(scratch, "backup");
      if ((await tree(source, copy)) !== fingerprint || (await tree(copy)) !== fingerprint)
        throw Error("Source changed during backup.");
      await rename(copy, backup);
    }
    if ((await tree(backup, working)) !== fingerprint || (await tree(working)) !== fingerprint)
      throw Error("Migration backup failed verification.");
    if (!(await exists(candidate))) {
      const stage = join(scratch, "pair");
      await enroll(join(working, "collection.anki2"), stage, url);
      await rename(stage, candidate);
    }
    // Check the source before looking up the saved Anki account, then
    // again after verification to catch a change during the network read.
    if (choice === "after-sync" && (await tree(source)) !== fingerprint)
      throw Error("Profile changed. Start a new migration.");
    const seal = await tree(candidate);
    const report = await verifyMigration(
      working,
      candidate,
      scratch,
      url,
      choice === "after-sync" ? source : undefined,
    );
    const inventory = { ...request, ...report, seal };
    if (
      (await tree(backup)) !== fingerprint ||
      (await tree(candidate)) !== seal ||
      (await tree(source)) !== fingerprint
    )
      throw Error("Profile changed. Start a new migration.");
    if (await exists(review)) {
      if (JSON.stringify(await json(review)) !== JSON.stringify(inventory))
        throw Error("The reviewed migration changed.");
    } else {
      const file = join(scratch, "verified.json");
      await writeFile(file, JSON.stringify(inventory), { flag: "wx", mode: 0o600, flush: true });
      await rename(file, review);
    }
    if (commit !== undefined) {
      if (commit !== seal) throw Error("Confirm the exact reviewed seal.");
      await rename(candidate, published);
    }
    return inventory;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
