import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { StudyClock } from "@orbit/contracts";

export const storedPosition = `CASE WHEN json_valid(c.data) THEN CASE WHEN json_type(c.data,'$.pos')='integer'
      THEN json_extract(c.data,'$.pos') END END`;

export function cardDue(row: Record<string, SQLOutputValue>, { today, now }: StudyClock) {
  const due = Number(row.odue) || Number(row.due);
  const isNew = row.type === 0;
  const pos = row.pos;
  const hasPosition = typeof pos === "number" && pos >= 0 && pos <= 0xffffffff;
  const duePosition = hasPosition ? pos | 0 : isNew ? Number(row.due) : null;
  const dueDate = isNew ? null : due > 1_000_000_000 ? due : now + (due - today) * 86400;
  return { dueDate, duePosition };
}

// A card's stored due value can be a new-card position, a scheduler day or a Unix timestamp.
export function cardScheduleReader(db: DatabaseSync) {
  const statement = db.prepare(`SELECT c.nid,c.type,c.ord,c.ivl,c.due,c.odue,
    ${storedPosition} AS pos,
    h.name AS home, n.tags FROM cards c JOIN notes n ON n.id=c.nid
    JOIN decks d ON d.id=c.did JOIN decks h ON h.id=CASE WHEN c.odid=0 THEN c.did ELSE c.odid END
    WHERE c.id=?`);
  return (cardId: number, clock: StudyClock) => {
    const row = statement.get(cardId);
    if (!row) throw Error("This card or its deck no longer exists.");
    return { row, ...cardDue(row, clock) };
  };
}
