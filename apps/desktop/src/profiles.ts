import { readLegacyGlobal } from "@orbit/collection/native/legacy-profile";
import { app, Menu, type BrowserWindow } from "electron";
import { lstat, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { listProfiles } from "./profile-store.ts";
import { profileTransition } from "./profile-transition.ts";
async function existing(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function desktopProfile(base: string, userData: string) {
  const preferences = join(userData, "active-profile.json");
  let saved: unknown;
  try {
    saved = JSON.parse(await readFile(preferences, "utf8")).name;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const names = await listProfiles(base);
  const legacy = readLegacyGlobal(base);
  const name =
    [saved, legacy.activeProfile, "User 1"].find(
      (candidate): candidate is string =>
        typeof candidate === "string" && names.includes(candidate),
    ) ??
    names[0] ??
    "User 1";
  const folder = join(base, name);
  const path = join(folder, "collection.anki2");
  if (!names.length) {
    const entry = await existing(folder);
    if ((entry && !entry.isDirectory()) || (await existing(path)))
      throw Error("Orbit could not create a collection in the default profile folder.");
  }
  async function save(value: string) {
    const temporary = preferences + "." + randomUUID();
    await writeFile(temporary, JSON.stringify({ name: value }), { mode: 0o600, flag: "wx" });
    await rename(temporary, preferences);
  }
  const transition = profileTransition(
    name,
    () => listProfiles(base),
    save,
    () => app.quit(),
    () => app.relaunch(),
  );
  const { select } = transition;
  return {
    select,
    defer: transition.defer,
    get pending() {
      return transition.pending;
    },
    closed: transition.closed,
    cancel: transition.cancel,
    name,
    language: legacy.language,
    path,
    create: !names.length,
    async choose(window: BrowserWindow, onError: (error: unknown) => void) {
      const available = await listProfiles(base);
      Menu.buildFromTemplate([
        ...available.map((value) => ({
          label: value,
          type: "radio" as const,
          checked: value === name,
          click: () => void select(value).catch(onError),
        })),
        { type: "separator" as const },
        {
          label: "Manage profiles…",
          click: () => window.webContents.send("orbit:event", "profiles"),
        },
      ]).popup({ window });
    },
  };
}
