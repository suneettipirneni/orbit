import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
import { readLegacySearchHistory } from "../legacy-profile/index.ts";
import { searchString } from "./search.ts";

export function browserSearchHistory(core: CoreCollection, profile: string) {
  const folder = dirname(core.databasePath);
  const path = join(folder, "orbit-search-history.json");
  function read(): string[] {
    let content: string;
    try {
      content = readFileSync(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return readLegacySearchHistory(dirname(folder), profile);
    }
    const entries: unknown = JSON.parse(content);
    if (!Array.isArray(entries) || !entries.every((entry) => typeof entry === "string"))
      throw Error("The saved browser search history could not be read.");
    return entries;
  }
  return (input: Commands["browserSearchHistory"]["input"]) => {
    if (input.profile !== profile) throw Error("The active profile changed.");
    const entries = read();
    if (!input.query?.trim()) return entries;
    const query = searchString(core, input.query, "all");
    if (entries[0] === query) return entries;
    const next = [query, ...entries.filter((entry) => entry !== query)].slice(0, 30);
    const temp = path + "." + randomUUID();
    try {
      writeFileSync(temp, JSON.stringify(next), { flag: "wx", mode: 0o600 });
      renameSync(temp, path);
    } finally {
      rmSync(temp, { force: true });
    }
    return next;
  };
}
