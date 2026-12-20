import type { SQLOutputValue } from "node:sqlite";
import type {
  BrowserCardRow,
  CardGridSource,
  CardGridSourceRow,
  CardResults,
  CardGridResults,
} from "@orbit/contracts";
import { gridSchedule, gridScheduleColumns, readBrowserGridPage } from "./browser-grid-page.ts";
import { cardDue, storedPosition } from "./card-due.ts";
import { cardState } from "./card-state.ts";
import { noteTags } from "./editor-source.ts";

const pageMetadata = `SELECT c.id,c.nid,c.flags,c.queue,c.type,c.due,c.odue,c.ivl,c.reps,c.lapses,
  d.name AS deck, nt.name AS noteType, n.tags, ${storedPosition} AS pos,
  n.mod AS noteMod, c.mod AS cardMod,
  CASE WHEN c.type != 0 THEN c.factor * 0.001 END AS cardEase,
  ${gridScheduleColumns}
  FROM cards c JOIN notes n ON n.id=c.nid JOIN notetypes nt ON nt.id=n.mid
  LEFT JOIN decks d ON d.id=c.did WHERE c.id IN (SELECT value FROM json_each(?))`;

function browserCard(
  face: CardGridSourceRow,
  fields: Record<string, SQLOutputValue>,
  page: CardGridSource,
): BrowserCardRow {
  return {
    ...face,
    ...cardDue(fields, page.clock),
    noteId: Number(fields.nid),
    flag: Number(fields.flags) & 7,
    tags: noteTags(String(fields.tags)),
    deck: String(fields.deck ?? page.missingDeck).replaceAll("\u001f", "::"),
    noteType: String(fields.noteType),
    state: cardState(Number(fields.queue), Number(fields.type)),
    intervalDays: Number(fields.ivl),
    reviews: Number(fields.reps),
    lapses: Number(fields.lapses),
  };
}

export function readBrowserCards(
  path: string,
  search: () => Promise<CardGridSource>,
): Promise<CardResults> {
  return readBrowserGridPage(path, pageMetadata, search, browserCard);
}

export function readCardGridPage(
  path: string,
  search: () => Promise<CardGridSource>,
): Promise<CardGridResults> {
  return readBrowserGridPage(path, pageMetadata, search, (row, fields, page) => {
    return {
      ...browserCard(row, fields, page),
      cardMod: Number(fields.cardMod),
      noteMod: Number(fields.noteMod),
      cardEase: fields.cardEase === null ? null : Number(fields.cardEase),
      ...gridSchedule(fields),
    };
  });
}
