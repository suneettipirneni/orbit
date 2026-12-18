import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, type FileHandle } from "node:fs/promises";
import { dirname, join } from "node:path";

// Collection files can be changed by other apps between the directory
// lookup and open. Verify the descriptor still identifies the same regular
// file. On success the caller owns it and must close it after streaming.
export async function openRegularFile(path: string) {
  let file: FileHandle | undefined;
  try {
    const before = await lstat(path, { bigint: true });
    if (!before.isFile()) throw Error();
    file = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    const stat = await file.stat({ bigint: true });
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino) throw Error();
    return { file, stat };
  } catch {
    await file?.close();
    throw new Error("Attachment unavailable in the current collection.");
  }
}

// The caller checks which conflict a user selected. This lower layer
// owns the private journal layout and verifies that the bytes still
// match the immutable object named in that record.
export async function openArchivedAttachment(directory: string, digest: string) {
  if (!/^[a-f0-9]{64}$/.test(digest)) throw Error("Invalid attachment digest.");
  const archive = join(dirname(directory), "orbit-media");
  if (!(await lstat(archive)).isDirectory()) throw Error("Attachment archive unavailable.");
  const { file, stat } = await openRegularFile(join(archive, digest));
  try {
    // Verify before sending headers. Keep the same open descriptor for both
    // passes so replacing the path cannot substitute another file. Neither
    // the worker queue nor a JSON response has to buffer a large recording.
    const hash = createHash("sha256");
    for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
    if (hash.digest("hex") !== digest) throw Error("The archived attachment is damaged.");
    return { file, stat };
  } catch (error) {
    await file.close();
    throw error;
  }
}
