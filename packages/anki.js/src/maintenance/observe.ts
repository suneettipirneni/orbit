import { lstatSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

// An owner may accidentally reopen Orbit while large attachments are
// being encrypted. Read data_version twice on the *same* connection so
// a commit to the WAL is visible even when the main file did not change.
// The inode check catches a database replaced at its original path.
function observe(path: string) {
  const file = lstatSync(path, { bigint: true });
  if (!file.isFile()) throw Error("Expected a regular journal database.");
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    const version = () => db.prepare("PRAGMA data_version").get()?.data_version;
    const before = version();
    return {
      [Symbol.dispose]() {
        db.close();
      },
      verify() {
        const after = lstatSync(path, { bigint: true });
        if (
          file.ino !== after.ino ||
          file.dev !== after.dev ||
          before === undefined ||
          before !== version()
        )
          throw Error("The source profile changed during maintenance. Close Orbit and retry.");
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

export async function withClosedReplica<T>(
  profile: string,
  stage: (verify: () => void) => Promise<T>,
) {
  using collection = observe(join(profile, "collection.anki2"));
  // A newly joined device can still have just the initial seed inventory.
  const path = join(profile, "orbit-media", "state.sqlite");
  using media = lstatSync(path, { throwIfNoEntry: false }) ? observe(path) : undefined;
  return await stage(() => {
    collection.verify();
    if (media) media.verify();
    else if (lstatSync(path, { throwIfNoEntry: false }))
      throw Error("Attachment journal opened during maintenance.");
  });
}
