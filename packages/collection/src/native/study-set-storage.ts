import { inspectReplica } from "./replica/inspect.ts";
import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { CoreCollection } from "@orbit/anki.js";
import { cardKey, reference, type CardRef, type SetSummary } from "@orbit/contracts";

interface Saved {
  /** Identifier for this saved. */
  id: string;
  /** Name identifying this saved. */
  name: string;
  /** Portable references to the selected cards. */
  refs: CardRef[];
}
type Entry = Saved & SetSummary & { deletedAt?: number };

export function studyPath(path: string, created: number) {
  return path + "." + created + ".study.sqlite";
}

export function openLocalSets(path: string, created: number) {
  const db = new DatabaseSync(studyPath(path, created));
  try {
    db.exec(
      "CREATE TABLE IF NOT EXISTS sets(id TEXT PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,refs TEXT NOT NULL)",
    );
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

// Read the titles shown by the paired library. Two devices can create sets
// with identical names while offline. Rust gives each a distinct display
// name so both can be restored into a local shelf with unique titles.
export function forkActiveSets(core: CoreCollection, destination: string) {
  const { sets } = core.invoke<{ sets: Entry[] }>("OrbitSync", { action: "studySets", refs: true });
  const [[created]] = core.query("SELECT crt FROM col");
  const active = sets.filter((set) => !set.deletedAt);
  if (!active.length) return 0;
  using db = openLocalSets(destination, Number(created));
  db.exec("BEGIN");
  const insert = db.prepare("INSERT INTO sets(id,name,refs) VALUES(?,?,?)");
  for (const set of active) {
    if (set.count !== set.refs.length) throw Error("Incomplete study set.");
    insert.run(set.id, set.name, JSON.stringify(set.refs));
  }
  db.exec("COMMIT");
  return active.length;
}

// Enrollment reads only portable membership, never timeline rows, from
// the source profile. Never follow a sidecar link into a different profile.
export function readStudySeed(path: string, created: number): Saved[] {
  const file = studyPath(path, created);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return [];
  if (!stat.isFile()) throw Error("Choose a profile with a regular study set file.");
  using db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  db.exec("PRAGMA trusted_schema=OFF");
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='sets' AND type='table'").get())
    throw Error("The study set file is missing its set table.");
  return db
    .prepare("SELECT id,name,refs FROM sets ORDER BY id")
    .all()
    .map((r) => ({
      id: String(r.id),
      name: String(r.name),
      refs: (JSON.parse(String(r.refs)) as CardRef[]).map(reference),
    }));
}

export function migrateStudySets(core: CoreCollection) {
  const { imported } = core.invoke<{ imported: boolean }>("OrbitSync", {
    action: "studySetImportStatus",
    source: "desktop",
  });
  if (imported) return;
  const [[created]] = core.query("SELECT crt FROM col");
  const sets = readStudySeed(core.databasePath, Number(created));
  core.invoke("OrbitSync", { action: "importStudySets", source: "desktop", sets });
}

// Paired profiles always read from the same database as the outbox. Local
// profiles keep their existing sidecar and never acquire replica tables.
export function setStorage(
  core: CoreCollection,
  local: () => DatabaseSync,
  privateCommit: () => void,
) {
  const { state } = inspectReplica(core);
  if (state === "incomplete")
    throw Error("Restore the original Orbit replica before editing study sets.");
  const paired = state === "paired";
  // Eager import lets another device see the sets even if this user
  // only studies. A damaged sidecar must not block opening the library
  // or uploading grades. Retry on the next shelf operation, which can
  // surface the error without treating an unreadable shelf as empty.
  let retryImport = false;
  function prepare() {
    try {
      migrateStudySets(core);
    } catch {
      retryImport = true;
    }
  }
  function ensureImported() {
    if (!retryImport) return;
    migrateStudySets(core);
    retryImport = false;
  }
  function edit(value: object) {
    ensureImported();
    core.invoke("OrbitSync", { action: "editStudySet", edit: value });
  }
  function query(id?: string) {
    ensureImported();
    return core.invoke<{ sets: Entry[] }>("OrbitSync", {
      action: "studySets",
      id,
      refs: id !== undefined,
    }).sets;
  }
  function list() {
    if (paired) {
      const sets = query();
      return {
        sets: sets.filter((s) => !s.deletedAt).map(({ id, name, count }) => ({ id, name, count })),
        deleted: sets.flatMap(({ id, name, count, deletedAt }) =>
          deletedAt ? [{ id, name, count, deletedAt }] : [],
        ),
      };
    }
    const sets = local()
      .prepare(
        "SELECT id,name,json_array_length(refs) AS count FROM sets ORDER BY name COLLATE NOCASE",
      )
      .all()
      .map((r) => ({ id: String(r.id), name: String(r.name), count: Number(r.count) }));
    return { sets, deleted: [] };
  }
  function find(id: string): Saved | undefined {
    if (paired) return query(id).find((set) => !set.deletedAt);
    const row = local().prepare("SELECT name,refs FROM sets WHERE id=?").get(id);
    return row ? { id, name: String(row.name), refs: JSON.parse(String(row.refs)) } : undefined;
  }
  function read(id: string) {
    const set = find(id);
    if (!set) throw Error("This study set is no longer available.");
    return set.refs;
  }
  function title(name: string, id?: string) {
    if (typeof name !== "string" || !name.trim() || name.length > 180)
      throw Error("Enter a set name up to 180 characters.");
    const trimmed = name.trim();
    if (
      paired &&
      (trimmed.toLowerCase() === "unsuspended today" ||
        list().sets.some((s) => s.id !== id && s.name.toLowerCase() === trimmed.toLowerCase()))
    )
      throw Error("A study set already uses this name.");
    return trimmed;
  }
  function prepareSet(name: string, cards: CardRef[]): Saved {
    return { id: randomUUID(), name: title(name), refs: cards.map(reference) };
  }
  function insertLocal(set: Saved) {
    if (
      !local()
        .prepare("INSERT OR IGNORE INTO sets VALUES(?,?,?)")
        .run(set.id, set.name, JSON.stringify(set.refs)).changes
    )
      throw Error("A study set already uses this name.");
  }
  function create(name: string, cards: CardRef[]) {
    const set = prepareSet(name, cards);
    if (paired) edit({ op: "create", set });
    else {
      insertLocal(set);
      privateCommit();
    }
    return set.id;
  }

  // A patch may include a whole list even if the user only changes one
  // card. Keep the portable references separate from local scheduler IDs.
  //
  //   paired    cards + optional set -> one native save -> one upload
  //   unpaired  private sidecar set -> save cards -> remove set on error
  //
  // A paired delete is a new synchronized action with a recovery window.
  // Never use it to compensate for a failed save. Local profiles retain
  // their separate private database and need no replica tables or key.
  function applyPatch(
    plan: { suspend: number[]; restore: number[] },
    cards: CardRef[],
    keepAs?: string,
  ) {
    const set = keepAs === undefined ? undefined : prepareSet(keepAs, cards);
    if (paired || !set) {
      core.invoke("OrbitStudyPatch", { ...plan, set });
    } else {
      insertLocal(set);
      try {
        core.invoke("OrbitStudyPatch", plan);
      } catch (error) {
        local().prepare("DELETE FROM sets WHERE id=?").run(set.id);
        throw error;
      }
      privateCommit();
    }
    return set;
  }
  function change(op: "add" | "remove", id: string, cards: CardRef[]) {
    const refs = cards.map(reference);
    if (paired) return edit({ op, id, refs });
    const members = new Map(read(id).map((r) => [cardKey(r), r]));
    const before = members.size;
    for (const ref of refs) {
      if (op === "add") members.set(cardKey(ref), ref);
      else members.delete(cardKey(ref));
    }
    // This operation can only add or only remove. An unchanged size
    // means every requested membership was already in the desired state.
    if (members.size === before) return;
    local()
      .prepare("UPDATE sets SET refs=? WHERE id=?")
      .run(JSON.stringify([...members.values()]), id);
    privateCommit();
  }
  return {
    prepare,
    // Time Machine normally creates missing tables. Do not let a grade
    // initialize a broken legacy database before the import can retry.
    importPending: () => retryImport,
    list,
    find,
    read,
    create,
    applyPatch,
    change,
    rename(id: string, name: string) {
      const next = title(name, id);
      if (paired) return edit({ op: "rename", id, name: next });
      if (local().prepare("SELECT 1 FROM sets WHERE id=? AND name=? COLLATE BINARY").get(id, next))
        return;
      if (!local().prepare("UPDATE OR IGNORE sets SET name=? WHERE id=?").run(next, id).changes)
        throw Error("Choose a different set name.");
      privateCommit();
    },
    remove(id: string) {
      if (paired) return edit({ op: "delete", id });
      if (local().prepare("DELETE FROM sets WHERE id=?").run(id).changes) privateCommit();
    },
    restore(id: string, deletedAt: number) {
      if (!paired || !Number.isSafeInteger(deletedAt)) throw Error("Reopen Recently deleted.");
      edit({ op: "restore", id, deletedAt });
    },
  };
}
