import { createReviewer, type Grade, type Turn } from "@orbit/study-sync/reviewer";
export { grades, type Grade, type Turn } from "@orbit/study-sync/reviewer";
import { createStudyClient, type StudyHost } from "@orbit/study-sync/collection";
export type { Face, Detail } from "@orbit/study-sync/collection";
import { createShelf } from "@orbit/study-sync/shelf";
import { createCardBrowser, type CardRow, type CardPage } from "@orbit/study-sync/browser";
import type {
  ExpoSyncModule,
  ExpoSnapshot,
  ExpoProfile,
  ExpoEnrollment,
} from "@orbit/sync-client/expo";
import { withCovers, type Deck, type Day, type Home as Library } from "@orbit/study-sync/home";
import { requireNativeModule } from "expo";
import { Alert } from "react-native";

export type { Deck, Day, Library, CardRow, CardPage };

export type { Draft } from "@orbit/study-sync/editor";
type StudyModule = {
  hasOrbitProfile(): boolean;
  orbitAccountOrigin(): string | null;
  needsOrbitRecovery(): boolean;
  recoverOrbit(invitation: string): Promise<void>;
  canRotateOrbit(): boolean;
  selectOrbitProfile(paired: boolean): void;
  ownsOrbit(): boolean;
  pairingMaterial(renew: boolean): Promise<string>;
  importDeck(uri: string, withScheduling: boolean): Promise<string>;
  exportDeck(id: string): Promise<string>;
  addListener(
    event: "onWatchReview",
    listener: (event: { token: string; action: Grade | "reveal" }) => void,
  ): { remove(): void };
  addListener(event: "onWatchPair", listener: (event: { id: string }) => void): { remove(): void };
  approveWatch(id: string): void;
  watchPresentation(
    token: string | null,
    revealed: boolean,
    busy: boolean,
    nearby: boolean,
  ): Promise<void>;
  reviewActivity(id: string, reviewed: number, remaining: number): void;
  homeReview(activity: string, state: string | null): void;
  addListener(
    event: "onHomeReview",
    listener: (event: {
      activity: string;
      action: Grade | "reveal" | "error";
      steps: number[];
      page?: string;
    }) => void,
  ): { remove(): void };
  reviewMediaReady(names: string[]): Promise<boolean>;
};

export const db = requireNativeModule<
  ExpoSyncModule & ExpoSnapshot & ExpoProfile & ExpoEnrollment & StudyHost & StudyModule
>("OrbitAnki");
export const studyShelfClient = createShelf(db);
export const reviewer = createReviewer(db);
export const study = createStudyClient(db);
export const cardBrowser = createCardBrowser(study);

export const due = (d: Deck) => d.newCount + d.learnCount + d.reviewCount;
export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
export const cards = (n: number) => n + (n === 1 ? " card" : " cards");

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
  const [tree, items] = await Promise.all([study.decks(), study.libraryItems()]);
  return withCovers(JSON.parse(tree), JSON.parse(items).orbitDeckCovers);
}

// Start scheduling only on explicit study intent. A presentation belongs to one
// navigation, so a retry or another visit can never reuse its rating token.
let sequence = 0;
let opening: { id: string; deck: string; turn: Promise<Turn | null> } | undefined;

export async function nextTurn(deck: string): Promise<Turn | null> {
  return reviewer.next(deck);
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
