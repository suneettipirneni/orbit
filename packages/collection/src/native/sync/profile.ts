import { createHash, randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { validSyncSettings, type SyncSettings } from "@orbit/contracts";
import { readLegacyProfile, type LegacyProfile } from "../legacy-profile/index.ts";

export type Preferences = LegacyProfile["sync"];
const defaults: Preferences = {
  automatic: true,
  mediaEnabled: true,
  periodicMinutes: 15,
  timeoutSeconds: 60,
  endpoint: "",
  currentEndpoint: "",
  hkey: "",
  account: "",
};

export function validateEndpoint(value: string) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !url.hostname ||
      /[\s\\]/.test(value) ||
      url.username ||
      url.password
    )
      throw Error();
  } catch {
    throw Error("Enter an HTTP or HTTPS server URL without embedded credentials.");
  }
}

export function syncProfile(databasePath: string, profile: string) {
  const folder = dirname(databasePath);
  const file = join(folder, ".orbit-sync.json");
  function read(): Preferences {
    let contents: string;
    try {
      contents = readFileSync(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const old = readLegacyProfile(dirname(folder), profile)?.sync;
      return old
        ? { ...old, timeoutSeconds: Math.max(30, Math.min(99999, old.timeoutSeconds)) }
        : { ...defaults };
    }
    const data = JSON.parse(contents);
    if (
      !validSyncSettings(data) ||
      !("hkey" in data) ||
      typeof data.hkey !== "string" ||
      !("account" in data) ||
      typeof data.account !== "string" ||
      !("currentEndpoint" in data) ||
      typeof data.currentEndpoint !== "string"
    )
      throw Error("The saved sync preferences could not be read.");
    return data as Preferences;
  }
  function write(value: Preferences) {
    const temporary = file + "." + randomUUID();
    try {
      writeFileSync(temporary, JSON.stringify(value), { flag: "wx", mode: 0o600, flush: true });
      renameSync(temporary, file);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  function publicSettings(p: Preferences) {
    const { automatic, mediaEnabled, periodicMinutes, timeoutSeconds, endpoint, account } = p;
    const settings = {
      automatic,
      mediaEnabled,
      periodicMinutes,
      timeoutSeconds,
      endpoint,
      account,
      signedIn: !!p.hkey,
    };
    const server = endpoint ? URL.parse(endpoint)?.hostname || "Custom server" : "AnkiWeb";
    return {
      ...settings,
      server,
      settingsVersion: createHash("sha256").update(JSON.stringify(settings)).digest("hex"),
    };
  }
  function check(input: { profile: string; version: string }) {
    const prefs = read();
    if (input.profile !== profile || publicSettings(prefs).settingsVersion !== input.version)
      throw Error("Sync settings changed. Reopen the dialog to load the current settings.");
    return prefs;
  }
  return { read, write, publicSettings, check };
}

export function auth(p: Preferences) {
  if (!p.hkey) throw Error("Sign in to sync this collection.");
  const endpoint = p.currentEndpoint || p.endpoint;
  validateEndpoint(endpoint);
  return { hkey: p.hkey, ...(endpoint && { endpoint }), ioTimeoutSecs: p.timeoutSeconds };
}

export function updatedPreferences(p: Preferences, settings?: SyncSettings): Preferences {
  const disconnected = { account: "", currentEndpoint: "", hkey: "" };
  if (!settings) return { ...p, ...disconnected };
  if (!validSyncSettings(settings)) throw Error("Invalid sync settings.");
  const { automatic, mediaEnabled, periodicMinutes, timeoutSeconds, endpoint } = settings;
  validateEndpoint(endpoint);
  return {
    ...p,
    automatic,
    mediaEnabled,
    periodicMinutes,
    timeoutSeconds,
    endpoint,
    ...(endpoint !== p.endpoint && disconnected),
  };
}
