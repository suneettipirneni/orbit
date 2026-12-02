import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { StudyQueueCard, StudyLogEntry, ReviewSummary } from "@orbit/contracts";

const ticket = () => randomBytes(16).toString("hex");

export class StudySession {
  readonly deck: { id: number; name: string };
  id = ticket();
  previous?: number;
  card?: StudyQueueCard;
  turn = ticket();
  private presentation = ticket();
  cardStarted = performance.now();
  entries: StudyLogEntry[] = [];
  endedEarly = false;
  finished = false;
  private started = performance.now();
  private elapsed = 0;

  constructor(deck: { id: number; name: string }) {
    this.deck = deck;
  }

  present(card: StudyQueueCard) {
    if (card.turn !== this.card?.turn) this.turn = ticket();
    if (card.cardId !== this.card?.cardId) {
      this.presentation = ticket();
      this.cardStarted = performance.now();
    }
    this.card = card;
    return {
      ...card,
      turn: this.turn,
      presentation: this.presentation,
      elapsedMs: Math.max(0, Math.floor(performance.now() - this.cardStarted)),
    };
  }

  finish(early: boolean) {
    this.elapsed += performance.now() - this.started;
    this.finished = true;
    this.endedEarly = early;
    this.card = undefined;
    this.id = ticket();
  }

  resume() {
    this.finished = false;
    this.endedEarly = false;
    this.started = performance.now();
    this.id = ticket();
  }

  summary(entries: StudyLogEntry[], canUndo: boolean): ReviewSummary {
    const ratings: ReviewSummary["ratings"] = [0, 0, 0, 0];
    for (const entry of entries) ratings[entry.rating - 1]++;
    return {
      id: this.id,
      deck: this.deck.name,
      ratings,
      endedEarly: this.endedEarly,
      elapsedSeconds: Math.floor(this.elapsed / 1000),
      uniqueCards: new Set(entries.map((e) => e.cardId)).size,
      canUndo,
    };
  }
}
