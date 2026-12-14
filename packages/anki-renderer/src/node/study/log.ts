import type { CoreCollection } from "@orbit/anki-core";
import type { StudyLogEntry } from "../../types.ts";

interface UndoStatus {
  undo: string;
  lastStep: number;
}

export function studyLog(core: CoreCollection) {
  // The undo counter restarts when a collection reopens. Bind undo to a receipt
  // issued by this owner as well as the matching live undo step and log row.
  let latest: { entry: StudyLogEntry; operation: string } | undefined;
  // Anki uses answeredAtMillis as the log key. Another device can already
  // have entries dated tomorrow, so the newest ID need not be this grade.
  // The owner runs lookup, AnswerCard and verification without yielding.
  function answerTime() {
    return core.invoke<{ stamp: number }>("OrbitSync", { action: "answerTime", now: Date.now() })
      .stamp;
  }

  function hasRating(id: number, cardId: number, rating: number) {
    return (
      core.query("SELECT 1 FROM revlog WHERE id = ? AND cid = ? AND ease = ?", [id, cardId, rating])
        .length === 1
    );
  }

  function record(id: number, cardId: number, rating: number) {
    latest = undefined;
    if (!hasRating(id, cardId, rating)) return null;
    const { undo, lastStep } = core.invoke<UndoStatus>("GetUndoStatus");
    const entry = { id, cardId, rating, step: lastStep };
    latest = { entry: { ...entry }, operation: undo };
    return entry;
  }

  function canUndo(entry: StudyLogEntry | undefined) {
    if (!latest || !entry) return false;
    const expected = latest.entry;
    if (
      entry.id !== expected.id ||
      entry.cardId !== expected.cardId ||
      entry.rating !== expected.rating ||
      entry.step !== expected.step
    )
      return false;
    const { undo, lastStep } = core.invoke<UndoStatus>("GetUndoStatus");
    return (
      lastStep === entry.step &&
      undo === latest.operation &&
      hasRating(entry.id, entry.cardId, entry.rating)
    );
  }

  function read(entries: StudyLogEntry[]) {
    const live: StudyLogEntry[] = [];
    const seen = new Set<number>();
    for (let offset = 0; offset < entries.length; offset += 500) {
      const batch = entries.slice(offset, offset + 500);
      const marks = batch.map(() => "?").join(",");
      const rows = core.query(
        "SELECT r.id,r.cid,r.ease FROM revlog r JOIN cards c ON c.id=r.cid WHERE r.id IN (" +
          marks +
          ")",
        batch.map((entry) => entry.id),
      );
      const byId = new Map(rows.map(([id, cardId, rating]) => [id, { cardId, rating }]));
      for (const entry of batch) {
        const row = byId.get(entry.id);
        if (row?.cardId === entry.cardId && row.rating === entry.rating && !seen.has(entry.id)) {
          seen.add(entry.id);
          live.push(entry);
        }
      }
    }
    return { entries: live, canUndo: canUndo(live.at(-1)) };
  }

  function undo(entry: StudyLogEntry) {
    if (!canUndo(entry)) throw Error("Another collection change now comes after this rating.");
    core.invoke("Undo");
    latest = undefined;
    return null;
  }
  return { answerTime, record, read, undo };
}
