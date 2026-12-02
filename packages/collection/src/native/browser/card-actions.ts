import type { CoreCollection } from "@orbit/anki-core";
import { validBrowserToggle, type BrowserToggle, type Commands } from "@orbit/contracts";
import { cardSelection, selectedNotes } from "./selection.ts";
type Count = { count: number };
export function changeCards(core: CoreCollection, input: Commands["changeCards"]["input"]) {
  const cards = cardSelection(core, input.cardIds);
  if (input.action === "flag") {
    if (!Number.isInteger(input.flag) || input.flag < 0 || input.flag > 7)
      throw Error("Choose a flag.");
    return {
      changed: core.invoke<Count>("SetFlag", {
        cardIds: cards.map((row) => row.id),
        flag: input.flag,
      }).count,
    };
  }
  if (input.action === "suspend" || input.action === "bury") {
    const suspend = input.action === "suspend";
    const cardIds = cards
      .filter((row) => (suspend ? row.queue !== -1 : row.queue >= 0))
      .map((row) => row.id);
    return {
      changed: core.invoke<Count>("BuryOrSuspendCards", {
        cardIds,
        mode: suspend ? "SUSPEND" : "BURY_USER",
      }).count,
    };
  }
  if (input.action !== "unsuspend" && input.action !== "unbury")
    throw Error("Unknown card action.");
  const cids = cards
    .filter((row) =>
      input.action === "unsuspend" ? row.queue === -1 : row.queue === -2 || row.queue === -3,
    )
    .map((row) => row.id);
  core.invoke("RestoreBuriedAndSuspendedCards", { cids });
  return { changed: cids.length };
}

export function toggleBrowserCards(core: CoreCollection, input: BrowserToggle) {
  if (!validBrowserToggle(input))
    throw Error("Choose a current row from the selected cards or notes.");
  if (input.action === "mark") {
    const selection = (ids: number[]) =>
      input.mode === "notes" ? { noteIds: ids } : { cardIds: ids };
    const noteIds = selectedNotes(core, selection(input.ids));
    const [currentNote] = selectedNotes(core, selection([input.currentId]));
    const [[tags]] = core.query("select tags from notes where id=?", [currentNote]);
    const marked = String(tags)
      .split(/\s+/)
      .some((tag) => tag.toLowerCase() === "marked");
    return {
      changed: marked
        ? core.invoke<Count>("FindAndReplaceTag", {
            noteIds,
            search: "^marked$",
            replacement: "",
            regex: true,
            matchCase: false,
          }).count
        : core.invoke<Count>("AddNoteTags", { noteIds, tags: "marked" }).count,
    };
  }
  let cardIds: number[];
  let currentId: number;
  if (input.mode === "notes") {
    const notes = selectedNotes(core, { noteIds: input.ids });
    const rows = core.query(
      "select id,nid from cards where nid in (select value from json_each(?)) order by ord,id",
      [JSON.stringify(notes)],
    );
    cardIds = rows.map(([id]) => Number(id));
    const current = rows.find(([, nid]) => Number(nid) === input.currentId);
    if (!current) throw Error("The current note has no cards.");
    currentId = Number(current[0]);
  } else {
    cardIds = cardSelection(core, input.ids).map((card) => card.id);
    currentId = input.currentId;
  }
  const [[queue, flags]] = core.query("select queue,flags from cards where id=?", [currentId]);
  if (input.action === "flag")
    return changeCards(core, {
      cardIds,
      action: "flag",
      flag: (Number(flags) & 7) === input.flag ? 0 : input.flag,
    });
  const restore =
    input.action === "suspend"
      ? Number(queue) === -1
      : Number(queue) === -2 || Number(queue) === -3;
  if (restore) {
    const changed = cardSelection(core, cardIds).filter((card) => card.queue < 0).length;
    core.invoke("RestoreBuriedAndSuspendedCards", { cids: cardIds });
    return { changed };
  }
  return {
    changed: core.invoke<Count>("BuryOrSuspendCards", {
      cardIds,
      mode: input.action === "suspend" ? "SUSPEND" : "BURY_USER",
    }).count,
  };
}
