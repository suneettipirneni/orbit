import { DatabaseSync } from "node:sqlite";
import { Proto } from "../package/schema-protobuf.ts";
import { enableSnapshotMetadataScans } from "../package/snapshot-collation.ts";

interface Template {
  name: string;
  qfmt: string;
  afmt: string;
  bqfmt?: string;
  bafmt?: string;
}
interface Model {
  name: string;
  type: number;
  css: string;
  latexsvg?: boolean;
  sortf?: number;
  flds: { name: string; preventDeletion?: boolean }[];
  tmpls: Template[];
}

function config(bytes: unknown) {
  if (!(bytes instanceof Uint8Array)) throw Error("Invalid Anki note type configuration.");
  return new Proto(bytes);
}

/** Load field and template ordinals from an export-owned database snapshot. */
export function snapshotModels(path: string): Map<string, Model> {
  const db = new DatabaseSync(path, { allowExtension: false });
  try {
    db.exec("pragma trusted_schema=off; begin");
    enableSnapshotMetadataScans(db);
    return readSnapshotModels(db);
  } finally {
    // Closing rolls back the transient schema changes, including on failure.
    db.close();
  }
}

// The caller owns the snapshot transaction and has enabled metadata scans.
export function readSnapshotModels(db: DatabaseSync): Map<string, Model> {
  const models = new Map<string, Model>();
  if (!db.prepare("select 1 from sqlite_schema where type='table' and name='notetypes'").get()) {
    const row = db.prepare("select models from col").get();
    const legacy: Record<string, Model> = JSON.parse(String(row?.models));
    return new Map(Object.entries(legacy));
  }
  for (const row of db
    .prepare("select cast(id as text) as id,name,config from notetypes not indexed")
    .iterate()) {
    const settings = config(row.config);
    models.set(String(row.id), {
      name: String(row.name),
      type: settings.n(1),
      sortf: settings.n(2),
      css: settings.str(3),
      latexsvg: settings.bool(7),
      flds: [],
      tmpls: [],
    });
  }
  for (const row of db
    .prepare(
      "select cast(ntid as text) as ntid,ord,name,config from fields not indexed order by ntid,ord",
    )
    .iterate()) {
    const model = models.get(String(row.ntid));
    if (model)
      model.flds[Number(row.ord)] = {
        name: String(row.name),
        preventDeletion: config(row.config).bool(11),
      };
  }
  for (const row of db
    .prepare(
      "select cast(ntid as text) as ntid,ord,name,config from templates not indexed order by ntid,ord",
    )
    .iterate()) {
    const model = models.get(String(row.ntid));
    if (model) {
      const c = config(row.config);
      model.tmpls[Number(row.ord)] = {
        name: String(row.name),
        qfmt: c.str(1),
        afmt: c.str(2),
        bqfmt: c.str(3),
        bafmt: c.str(4),
      };
    }
  }
  return models;
}
