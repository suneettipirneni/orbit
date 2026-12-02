import type { NoteGridResults, NoteGridSource } from "@orbit/contracts";
import { readBrowserGridPage } from "./browser-grid-page.ts";

// Search matches admit notes. Display values include every sibling, even when
// the matching card is suspended or lives in a different deck.
const metadata = `WITH requested AS (SELECT value AS id FROM json_each(?)),
  summary AS (
    SELECT nid, min(id) AS firstId, max(mod) AS cardMod, sum(reps) AS reviews,
      sum(lapses) AS lapses, count(DISTINCT did) AS decks,
      avg(CASE WHEN type != 0 THEN factor END) AS ease,
      avg(CASE WHEN type IN (2,3) THEN ivl END) AS intervalDays,
      min(CASE WHEN odid = 0 AND type != 0 AND queue = 1 THEN due END) AS dueTime,
      min(CASE WHEN odid = 0 AND type != 0 AND queue > 1
        AND (due <= 365000 OR queue IN (2,3)) THEN due END) AS dueDay
    FROM cards WHERE nid IN (SELECT id FROM requested) GROUP BY nid
  )
  SELECT n.id, n.mod AS noteMod, summary.*, d.name AS deck, o.name AS originalDeck,
    coalesce(json_extract(iif(json_valid(c.data), c.data, '{}'), '$.pos'),
      CASE WHEN c.type = 0 THEN c.due END) AS originalPosition,
    json_extract(iif(json_valid(c.data), c.data, '{}'), '$.s') AS stability,
    json_extract(iif(json_valid(c.data), c.data, '{}'), '$.d') AS difficulty
  FROM requested JOIN notes n ON n.id = requested.id LEFT JOIN summary ON summary.nid = n.id
  LEFT JOIN cards c ON c.id = summary.firstId LEFT JOIN decks d ON d.id = c.did
  LEFT JOIN decks o ON o.id = c.odid`;

export function readNoteGridPage(
  path: string,
  search: () => Promise<NoteGridSource>,
): Promise<NoteGridResults> {
  return readBrowserGridPage(path, metadata, search, (row, fields, page) => {
    const deck = String(fields.deck ?? "").replaceAll("\u001f", "::");
    const original = String(fields.originalDeck ?? "").replaceAll("\u001f", "::");
    const due = Math.min(
      fields.dueTime === null ? Infinity : Number(fields.dueTime),
      fields.dueDay === null ? Infinity : page.now + (Number(fields.dueDay) - page.today) * 86400,
    );
    const memory = typeof fields.difficulty === "number" && typeof fields.stability === "number";
    return {
      ...row,
      noteMod: Number(fields.noteMod),
      cardMod: fields.cardMod === null ? null : Number(fields.cardMod),
      reviews: Number(fields.reviews),
      lapses: Number(fields.lapses),
      deck:
        Number(fields.decks) > 1 ? `(${fields.decks})` : original ? `${deck} (${original})` : deck,
      due: Number.isFinite(due) ? due : null,
      cardEase: fields.ease === null ? null : Math.floor(Number(fields.ease) / 10) / 100,
      intervalDays: fields.intervalDays === null ? null : Number(fields.intervalDays),
      originalPosition: fields.originalPosition === null ? null : Number(fields.originalPosition),
      stability: memory ? Number(fields.stability) : null,
      difficulty: memory ? Number(fields.difficulty) : null,
    };
  });
}
