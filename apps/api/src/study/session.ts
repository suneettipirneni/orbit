import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { StudyQueueCard, StudyLogEntry, ReviewSummary } from "@orbit/contracts";
import { reviewChangeFor, type ReviewChange } from "@orbit/contracts/study-review";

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
  // The second reply boundary is between the host and the renderer.
  // Only the most recent tap can still be waiting for its next face.
  // Keep no copy of that face here. A remote change may have replaced it.
  private lastGrade?: { id: string; turn: string; rating: number };

  committed(rating?: number) {
    this.lastGrade = rating === undefined ? undefined : { id: this.id, turn: this.turn, rating };
  }

  gradeResult({ id, turn, rating }: { id: string; turn: string; rating: number }) {
    const last = this.lastGrade;
    if (!last || last.id !== id || last.turn !== turn || last.rating !== rating) return null;
    return this.finished ? { id, next: null } : { id };
  }
  endedEarly = false;
  finished = false;
  private started = performance.now();
  private elapsed = 0;
  private checkSync = false;
  private change?: ReviewChange;

  constructor(deck: { id: number; name: string }) {
    this.deck = deck;
  }

  synced() {
    if (this.card) this.checkSync = true;
  }

  accepts(turn: string) {
    return !this.finished && !this.change && this.turn === turn;
  }

  // Check the scheduler's ticket, not just the card ID. A note edit or
  // a second review of a learning card may leave the same card on top.
  read(card: StudyQueueCard | null, resume = false) {
    if (this.card && (this.checkSync || this.change) && !resume) {
      this.checkSync = false;
      if (this.change || card?.turn !== this.card.turn) {
        this.change = reviewChangeFor(this.card.cardId, card?.cardId);
        return { ...this.snapshot(this.card), preserved: true, change: this.change };
      }
      return { ...this.present(card), preserved: true };
    }
    return card ? this.present(card) : null;
  }

  present(card: StudyQueueCard) {
    // Accepting an update must require a new reveal and a fresh timer,
    // even when the note was edited in place.
    if (this.change) this.card = undefined;
    this.change = undefined;
    this.checkSync = false;
    if (card.turn !== this.card?.turn) this.turn = ticket();
    if (card.cardId !== this.card?.cardId) {
      this.presentation = ticket();
      this.cardStarted = performance.now();
    }
    this.card = card;
    return this.snapshot(card);
  }

  private snapshot(card: StudyQueueCard) {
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
    this.checkSync = false;
    this.change = undefined;
    this.endedEarly = early;
    this.card = undefined;
    this.id = ticket();
  }

  resume() {
    this.lastGrade = undefined;
    this.finished = false;
    this.endedEarly = false;
    this.started = performance.now();
    this.id = ticket();
  }

  summary(entries: StudyLogEntry[], canUndo: boolean, retainedAnswers = 0): ReviewSummary {
    const ratings: ReviewSummary["ratings"] = [0, 0, 0, 0];
    for (const entry of entries) ratings[entry.rating - 1]++;
    return {
      id: this.id,
      deck: this.deck.name,
      ratings,
      ...(retainedAnswers && { retainedAnswers }),
      endedEarly: this.endedEarly,
      elapsedSeconds: Math.floor(this.elapsed / 1000),
      uniqueCards: new Set(entries.map((e) => e.cardId)).size,
      canUndo,
    };
  }
}
