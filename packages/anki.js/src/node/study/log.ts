import type { CoreCollection } from "@orbit/anki.js";
import type { StudyLogEntry } from "../../types.ts";

interface UndoStatus {
  /** Operation available to undo. */
  undo: string;
  /** Latest operation recorded in the undo history. */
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
    return core.invoke<{ stamp: number; paired: boolean }>("OrbitSync", {
      action: "answerTime",
      now: Date.now(),
    });
  }

  // Keep physical timestamps out of the session. Resolve them again at
  // every read and immediately before Undo, which may race an incoming page.
  function locate(entries: StudyLogEntry[]) {
    type State = "live" | "covered" | "restored" | "missing" | "conflict";
    return core.invoke<{ states: State[] }>("OrbitSync", {
      action: "reviewLog",
      entries,
    }).states;
  }

  // A recovered receipt proves a past commit. Reading it must never
  // attach the undo counter of a different owner to this session.
  function result({ commandId }: { commandId: string }) {
    return core.invoke<{ entry: StudyLogEntry | null }>("OrbitSync", {
      action: "gradeCommand",
      commandId,
    }).entry;
  }

  function record(id: number, cardId: number, rating: number, saved?: StudyLogEntry) {
    latest = undefined;
    if (saved) {
      // Only a fresh, successful AnswerCard can authorize native Undo.
      // An unavailable undo stack cannot erase a committed answer.
      try {
        const { undo, lastStep } = core.invoke<UndoStatus>("GetUndoStatus");
        if (lastStep === saved.step) latest = { entry: { ...saved }, operation: undo };
      } catch {
        // Return the durable result with Undo disabled.
      }
      return saved;
    }
    const proof = core.invoke<{ operationId?: string } | null>("OrbitSync", {
      action: "reviewReceipt",
      entry: { id, cardId, rating },
    });
    if (!proof) return null;
    const { undo, lastStep } = core.invoke<UndoStatus>("GetUndoStatus");
    const entry = { id, cardId, rating, step: lastStep, ...proof };
    latest = { entry: { ...entry }, operation: undo };
    return entry;
  }

  function canUndo(entry: StudyLogEntry | undefined) {
    if (!latest || !entry) return false;
    const expected = latest.entry;
    if (
      entry.operationId !== expected.operationId ||
      entry.id !== expected.id ||
      entry.cardId !== expected.cardId ||
      entry.rating !== expected.rating ||
      entry.step !== expected.step
    )
      return false;
    const { undo, lastStep } = core.invoke<UndoStatus>("GetUndoStatus");
    return lastStep === entry.step && undo === latest.operation;
  }

  function read(entries: StudyLogEntry[]) {
    const live: StudyLogEntry[] = [];
    const seen = new Set<string | number>();
    let lastIsLive = false;
    let retainedAnswers = 0;
    for (let offset = 0; offset < entries.length; offset += 500) {
      const batch = entries.slice(offset, offset + 500);
      const states = locate(batch);
      for (const [index, entry] of batch.entries()) {
        // A confirmed and a pending grade can briefly share one physical
        // timestamp. Only the live row is eligible for native Undo.
        const key = entry.operationId ?? entry.id;
        const state = states[index];
        if (seen.has(key)) continue;
        if (state === "conflict") {
          seen.add(key);
          retainedAnswers++;
        } else if (state === "live" || state === "covered" || state === "restored") {
          seen.add(key);
          lastIsLive = state === "live";
          live.push(entry);
        }
      }
    }
    return {
      entries: live,
      canUndo: lastIsLive && canUndo(live.at(-1)),
      ...(retainedAnswers && { retainedAnswers }),
    };
  }

  function undo(entry: StudyLogEntry) {
    if (!canUndo(entry) || locate([entry])[0] !== "live")
      throw Error("Another collection change now comes after this rating.");
    core.invoke("Undo");
    latest = undefined;
    return null;
  }
  return { answerTime, result, record, read, undo };
}
