import type { openCollection } from "@orbit/anki-core";

export function seedHistory(core: ReturnType<typeof openCollection>) {
  const ntid = core
    .invoke<{ entries: { id: string; name: string }[] }>("GetNotetypeNames")
    .entries.find((n) => n.name === "Basic")!.id;
  const day = 86400000;
  for (let index = 0; index < 15; index++) {
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [String(index), "answer"];
    const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 });
    const [cid] = core.invoke<{ cids: string[] }>("CardsOfNote", { nid: noteId }).cids;
    for (let repetition = 0; repetition < 3; repetition++) {
      core.query("insert into revlog values (?,?,0,3,4,0,2500,1750,?)", [
        Math.floor(Date.now() / day) * day - (15 - 4 * repetition) * day + index,
        cid,
        repetition ? 1 : 0,
      ]);
    }
    if (!index) core.query("update cards set queue=-1 where id=?", [cid]);
  }
}
