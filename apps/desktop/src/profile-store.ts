import { lstat, mkdir, readdir, rename, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";

export function profileName(value: string) {
  const name = value.trim().normalize("NFC");
  if (
    !name ||
    name.length > 80 ||
    name.startsWith(".") ||
    /[<>:"/\\|?*]/u.test(name) ||
    [...name].some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    ) ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  )
    throw Error("Use a profile name of 1–80 characters without path separators or reserved names.");
  return name;
}

export async function listProfiles(base: string) {
  const entries = await readdir(base, { withFileTypes: true });
  const names: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    try {
      if ((await lstat(join(base, entry.name, "collection.anki2"))).isFile())
        names.push(entry.name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return names.sort((a, b) => a.localeCompare(b));
}

/** Mutations are serialized; active collections are never moved while open. */
export function profileStore(
  base: string,
  active: () => string,
  initialize: (database: string) => Promise<void>,
  trash: (folder: string) => Promise<void>,
) {
  let pending: Promise<unknown> = Promise.resolve();
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  }
  async function destination(value: string) {
    const name = profileName(value);
    const fold = (text: string) => text.normalize("NFC").toLowerCase();
    if ((await readdir(base)).some((entry) => fold(entry) === fold(name)))
      throw Error("A profile or folder with that name already exists.");
    return name;
  }
  async function inactive(name: string) {
    if (name === active())
      throw Error("Switch to another profile before renaming or removing this one.");
    if (!(await listProfiles(base)).includes(name))
      throw Error("This profile is no longer available.");
    const folder = join(base, name);
    if (!(await lstat(folder)).isDirectory())
      throw Error("Profile folders cannot be symbolic links.");
    return folder;
  }
  return {
    idle: () => pending,
    validateDestination: destination,
    list: () => listProfiles(base),
    create: (value: string) =>
      serial(async () => {
        const name = await destination(value);
        const folder = join(base, name);
        await mkdir(folder, { mode: 0o700 });
        try {
          await initialize(join(folder, "collection.anki2"));
          if (!(await lstat(join(folder, "collection.anki2"))).isFile())
            throw Error("The new collection was not created.");
        } catch (error) {
          await rm(folder, { recursive: true, force: true });
          throw error;
        }
        return name;
      }),
    rename: (name: string, value: string) =>
      serial(async () => {
        const source = await inactive(name);
        const next = await destination(value);
        const target = join(base, next);
        // Reserve the name rather than overwriting a folder introduced by another request.
        await mkdir(target, { mode: 0o700 });
        try {
          await rename(source, target);
        } catch (error) {
          await rmdir(target).catch(() => {});
          throw error;
        }
        return next;
      }),
    remove: (name: string) =>
      serial(async () => {
        const source = await inactive(name);
        if ((await listProfiles(base)).length <= 1) throw Error("Keep at least one profile.");
        await trash(source);
      }),
  };
}
