import { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";

export async function deckCounts(
  path: string,
  missingDeck: string,
  notes: string[],
  signal: AbortSignal,
) {
  const counts = new Map<string, number>();
  if (!notes.length) return [];
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    const query = db.prepare(`
      SELECT coalesce(d.name, ?) AS name, count(*) AS cards FROM cards c
      LEFT JOIN decks d ON d.id = CASE WHEN c.odid=0 THEN c.did ELSE c.odid END
      WHERE c.nid IN (SELECT cast(value AS INTEGER) FROM json_each(?))
      GROUP BY d.id ORDER BY d.id`);
    for (let i = 0; i < notes.length; i += 512) {
      signal.throwIfAborted();
      for (const row of query.iterate(missingDeck, JSON.stringify(notes.slice(i, i + 512)))) {
        const name = String(row.name).replaceAll("\x1f", "::");
        counts.set(name, (counts.get(name) ?? 0) + Number(row.cards));
      }
      if (i + 512 < notes.length) await setImmediate();
    }
  } finally {
    db.close();
  }
  return Array.from(counts, ([name, cards]) => ({ name, cards })).sort((a, b) => b.cards - a.cards);
}
