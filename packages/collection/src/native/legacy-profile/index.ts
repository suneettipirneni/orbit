import { statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SyncSettings } from "@orbit/contracts";
import { maxPickleBytes, pickleFields } from "./pickle.ts";

const globalKeys = ["last_loaded_profile_name", "defaultLang"];
const directoryKeys = ["importDirectory", "exportDirectory"];
const profileKeys = [
  ...directoryKeys,
  "orbitSidebarCollapsed",
  "autoSync",
  "syncMedia",
  "autoSyncMediaMinutes",
  "networkTimeout",
  "customSyncUrl",
  "currentSyncUrl",
  "syncKey",
  "syncUser",
];
function fields(base: string, name: string, keys: string[]) {
  const path = join(base, "prefs21.db");
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) throw Error("Anki profile preferences are not a regular file.");
  using db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF");
  // Bound allocation before crossing the SQLite/JS boundary. Old Anki releases
  // could store pickles with a text type, hence the explicit blob cast.
  const row = db
    .prepare(
      "SELECT CASE WHEN length(CAST(data AS BLOB)) BETWEEN 1 AND ? THEN CAST(data AS BLOB) END AS data FROM profiles WHERE name = ? COLLATE NOCASE",
    )
    .get(maxPickleBytes, name);
  if (!row) return null;
  if (!(row.data instanceof Uint8Array)) throw Error("Invalid legacy profile preference record.");
  try {
    return pickleFields(row.data, keys);
  } catch {
    throw Error("Unsupported or damaged legacy profile preferences.");
  }
}

export interface LegacyGlobal {
  /** Profile currently open in the desktop host. */
  activeProfile?: string;
  /** Language used to load localized text. */
  language?: string;
}
export function readLegacyGlobal(base: string): LegacyGlobal {
  const prefs = fields(base, "_global", globalKeys);
  const name = prefs?.get("last_loaded_profile_name"),
    lang = prefs?.get("defaultLang");
  const safeName =
    typeof name === "string" &&
    name.length &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("\0") &&
    ![".", "..", "_global"].includes(name.toLowerCase());
  return {
    ...(safeName && { activeProfile: name }),
    ...(typeof lang === "string" && lang.length && { language: lang }),
  };
}

export function readLegacySearchHistory(base: string, name: string): string[] {
  if (!name || name.toLowerCase() === "_global") return [];
  const history = fields(base, name, ["searchHistory"])?.get("searchHistory");
  return Array.isArray(history) ? [...new Set(history.filter(Boolean))].slice(0, 30) : [];
}

export interface LegacyProfile {
  /** Directory last used to import files. */
  importDirectory: string;
  /** Directory last used to export files. */
  exportDirectory: string;
  /** Whether the workspace sidebar is folded away. */
  sidebarCollapsed: boolean;
  /** Contains a credential. Keep this object in the privileged process. */
  sync: SyncSettings & { account: string; currentEndpoint: string; hkey: string };
}

/** Read only transfer paths when opening a file picker. */
export function readLegacyDirectories(base: string, name: string) {
  const prefs =
    !name || name.toLowerCase() === "_global" ? null : fields(base, name, directoryKeys);
  const input = prefs?.get("importDirectory"),
    output = prefs?.get("exportDirectory");
  return {
    importDirectory: typeof input === "string" ? input : "",
    exportDirectory: typeof output === "string" ? output : "",
  };
}

export function readLegacyProfile(base: string, name: string): LegacyProfile | null {
  if (!name || name.toLowerCase() === "_global") return null;
  const prefs = fields(base, name, profileKeys);
  if (!prefs) return null;
  const string = (key: string) => {
    const value = prefs.get(key);
    return typeof value === "string" ? value : "";
  };
  const bool = (key: string, fallback: boolean) => {
    const value = prefs.get(key);
    return typeof value === "boolean" ? value : fallback;
  };
  const integer = (key: string, fallback: number) => {
    const value = prefs.get(key);
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
      ? value
      : fallback;
  };
  return {
    importDirectory: string("importDirectory"),
    exportDirectory: string("exportDirectory"),
    sidebarCollapsed: bool("orbitSidebarCollapsed", false),
    sync: {
      automatic: bool("autoSync", true),
      mediaEnabled: bool("syncMedia", true),
      periodicMinutes: integer("autoSyncMediaMinutes", 15),
      timeoutSeconds: integer("networkTimeout", 60) || 60,
      endpoint: string("customSyncUrl"),
      currentEndpoint: string("currentSyncUrl"),
      account: string("syncUser"),
      hkey: string("syncKey"),
    },
  };
}
