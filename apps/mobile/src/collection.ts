import { withCovers, type Deck, type Day, type Home as Library } from "@orbit/study-sync/home";
import { requireNativeModule } from "expo";
import { Alert } from "react-native";

export type { Deck, Day, Library };

export type Draft = {
  id?: string;
  // Native fingerprints from the original editor read. Leave them intact
  // as the user types so the owner can recognize untouched fields.
  revision?: { identity: string; fields: string[]; tags: string };
  deckID: string;
  labels: string[];
  fields: string[];
  tags: string;
};
export type CardRow = { id: string; deck: string; title: string; marked: boolean; queue: number };
export type Face = { front: string; back: string; css: string; media: string };
export type Detail = {
  face: Face;
  draft: Draft;
  noteType?: string;
  template?: string;
  reviews: number;
  queue: number;
  interval: number;
  lapses: number;
  deck: string;
  history: { timestamp: number; rating: number; milliseconds: number }[];
};
export type Turn = {
  id: string;
  cardID: string;
  deckName: string;
  face: Face;
  remaining: number;
  counts: number[];
  intervals: string[];
};
export const grades = ["again", "hard", "good", "easy"] as const;
export type Grade = (typeof grades)[number];

export const db = requireNativeModule<{
  addListener(
    event: "onTablesChanged",
    listener: (change: { tables: string[]; rows?: import("@orbit/sync-client").RowBatch }) => void,
  ): { remove(): void };
  hasOrbitProfile(): boolean;
  orbitAccountOrigin(): string | null;
  needsOrbitRecovery(): boolean;
  recoverOrbit(uri: string): Promise<void>;
  canRotateOrbit(): boolean;
  rebuildOrbit(uri: string): Promise<void>;
  rotateOrbit(uri: string): Promise<void>;
  selectOrbitProfile(paired: boolean): void;
  joinOrbitCode(code: string): Promise<void>;
  ownsOrbit(): boolean;
  pairingMaterial(renew: boolean): Promise<string>;
  enrollmentNonce(): string;
  stageOrbit(endpoint: string): Promise<string>;
  orbitObject(id: string): Promise<Uint8Array>;
  publishingOrbit(nonce: string): Promise<void>;
  finishOrbit(): Promise<void>;
  saveCover(id: string, json: string): Promise<void>;
  orbitPause(paused: boolean | null): Promise<boolean | null>;
  orbitLocalStatus(): Promise<string>;
  orbitUploadStatus(operationId: string): Promise<string>;
  orbitMediaStatus(): Promise<string>;
  orbitMediaConflictPage(before: number | null, name: string | null): Promise<string>;
  recoverMediaConflict(cursor: number, name: string, digest: string): Promise<string>;
  exportMediaConflict(cursor: number, digest: string): Promise<string>;
  orbitConflictPage(before: number | null, cardId: string | null): Promise<string>;
  orbitResolveConflict(id: string, version: string, choice: string): Promise<string>;
  syncOrbit(wait: boolean): Promise<string>;
  syncOrbitMedia(wait: boolean): Promise<string>;
  timeMachine(): Promise<string>;
  clearTimeMachine(): Promise<void>;
  studySets(includeRefs: boolean): Promise<string>;
  studySet(id: string): Promise<string>;
  studyCards(ids: string[], refs: string): Promise<string>;
  updateSet(name: string, refs: string, remove: boolean, expectedID: string | null): Promise<void>;
  restoreSet(id: string, deletedAt: number): Promise<void>;
  changeStudyCards(changes: string, incoming: boolean): Promise<number>;
  undoStudyChanges(step: number): Promise<void>;
  libraryItems(): Promise<string>;
  studyTiming(): Promise<string>;
  reviewDays(boundaries: number[]): Promise<string>;
  scheduledCounts(today: number, cutoff: number): Promise<string>;
  editTicket(): string;
  deckSaved(ticket: string, name: string, id: string, expected: string): Promise<boolean>;
  submitDeck(
    name: string,
    id: string | null,
    expected: string | null,
    ticket: string | null,
  ): Promise<string>;
  deletionPreview(target: "deck" | "note", id: string): Promise<string>;
  confirmDeletion(target: "deck" | "note", id: string, revision: string): Promise<void>;
  sampleDeck(): Promise<void>;
  noteSaved(ticket: string, draft: string): Promise<boolean>;
  submitNote(draft: string, ticket: string | null): Promise<string>;
  importDeck(uri: string, withScheduling: boolean): Promise<string>;
  exportDeck(id: string): Promise<string>;
  decks(): Promise<string>;
  matchingCards(query: string): Promise<string[]>;
  filterValues(field: string): Promise<string[]>;
  browse(text: string, scope: string, deck: string | null): Promise<string>;
  more(cursor: string): Promise<string>;
  endSearch(cursor: string): Promise<void>;
  detail(id: string): Promise<string>;
  reviewActivity(id: string, reviewed: number, remaining: number): void;
  next(deck: string): Promise<string>;
  refreshReview(deck: string, token: string | null, session: string): Promise<string>;
  reviewMediaReady(names: string[]): Promise<boolean>;
  buryReview(token: string): Promise<void>;
  grade(token: string, grade: Grade, session: string): Promise<number[]>;
  gradeResult(token: string, grade: Grade, session: string): Promise<number[] | null>;
  undoReview(step: number): Promise<void>;
}>("OrbitAnki");

export const due = (d: Deck) => d.newCount + d.learnCount + d.reviewCount;
export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
export const cards = (n: number) => n + (n === 1 ? " card" : " cards");

export function flatten(decks: Deck[], parent = ""): (Deck & { path: string })[] {
  return decks.flatMap((d) => {
    const path = parent + d.name;
    return [{ ...d, path }, ...flatten(d.children, path + "::")];
  });
}

export function message(error: unknown) {
  return (
    String(error instanceof Error ? error.message : error)
      .split("→ Caused by: ")
      .pop() ?? "Try again."
  );
}

export function report(error: unknown) {
  Alert.alert("Couldn’t finish", message(error));
}

export async function deckTree(): Promise<Deck[]> {
  const [tree, items] = await Promise.all([db.decks(), db.libraryItems()]);
  return withCovers(JSON.parse(tree), JSON.parse(items).orbitDeckCovers);
}

// Start scheduling only on explicit study intent. A presentation belongs to one
// navigation, so a retry or another visit can never reuse its rating token.
let sequence = 0;
let opening: { id: string; deck: string; turn: Promise<Turn | null> } | undefined;

export async function nextTurn(deck: string): Promise<Turn | null> {
  return JSON.parse(await db.next(deck));
}

export function beginStudy(deck: string) {
  if (opening?.deck === deck) return;
  const id = String(++sequence);
  const turn = nextTurn(deck);
  void turn.catch(() => {}); // Reported by the review screen.
  opening = { id, deck, turn };
  return id;
}

export function firstTurn(deck: string, id?: string) {
  if (!opening || opening.id !== id || opening.deck !== deck) return nextTurn(deck);
  const { turn } = opening;
  opening = undefined;
  return turn;
}
