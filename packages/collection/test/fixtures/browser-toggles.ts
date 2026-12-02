import { openCollection } from "@orbit/anki-core";
export function seedBrowserToggles(path: string) {
  const core = openCollection(path, { create: true });
  try {
    const ntid = core
      .invoke<{ entries: { id: string; name: string }[] }>("GetNotetypeNames")
      .entries.find((type) => type.name === "Basic (and reversed card)")!.id;
    for (const name of ["Alpha", "Beta", "Outside"]) {
      const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = [name, name + " answer"];
      core.invoke("AddNote", { note, deckId: 1 });
    }
    const rows = core.query(
      "select c.id,c.nid,c.ord,n.sfld from cards c join notes n on n.id=c.nid order by n.sfld,c.ord",
    );
    return rows.map(([id, nid, ord, name]) => ({
      id: Number(id),
      noteId: Number(nid),
      ord: Number(ord),
      name: String(name),
    }));
  } finally {
    core.close();
  }
}
