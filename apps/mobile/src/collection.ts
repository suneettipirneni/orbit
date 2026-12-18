import { requireNativeModule } from "expo";
import { Alert, AppState } from "react-native";
import { validDeckArt, type DeckArt } from "@orbit/contracts";
import { useSyncExternalStore, use, useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";

export interface Deck {
  deckId: string;
  art?: DeckArt;
  inheritedArt?: DeckArt;
  name: string;
  children: Deck[];
  newCount: number;
  learnCount: number;
  reviewCount: number;
  totalIncludingChildren: number;
  filtered: boolean;
}

export type Day = { date: number; ratings: number[]; seconds: number };
export type Library = { decks: Deck[]; days: Day[]; forecast: number[] };
export type Draft = {
  id?: string;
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
  deckName: string;
  face: Face;
  remaining: number;
  counts: number[];
  intervals: string[];
};
export const grades = ["again", "hard", "good", "easy"] as const;
export type Grade = (typeof grades)[number];

export const db = requireNativeModule<{
  timeMachine(): Promise<string>;
  clearTimeMachine(): Promise<void>;
  studySets(): Promise<string>;
  studyCards(ids: string[], refs: string): Promise<string>;
  updateSet(name: string, refs: string, remove: boolean): Promise<void>;
  changeStudyCards(changes: string, incoming: boolean): Promise<number>;
  undoStudyChanges(step: number): Promise<void>;
  library(): Promise<string>;
  saveCover(id: string, json: string): Promise<void>;
  saveDeck(name: string, id: string | null): Promise<string>;
  deleteDeck(id: string): Promise<void>;
  sampleDeck(): Promise<void>;
  deleteNote(id: string): Promise<void>;
  saveNote(draft: string): Promise<void>;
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
  grade(token: string, grade: Grade): Promise<void>;
  undo(): Promise<void>;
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

// These are display snapshots only. Every focus still reads from the actor.
let latestLibrary: Library | undefined;
let latestDecks: Deck[] | undefined;
// Card rows and review headers only know the deck path. Resolve inherited
// covers once per tree read, without opening the collection for every row.
const coverListeners = new Set<() => void>();
let byPath = new Map<string, DeckArt>();
function publishDecks(decks: Deck[]) {
  const covers = new Map<string, DeckArt>();
  function visit(deck: Deck, prefix: string, parent?: DeckArt) {
    const path = prefix + deck.name;
    if (!validDeckArt(deck.art)) delete deck.art;
    deck.inheritedArt = parent;
    const art = deck.art ?? parent;
    if (art) covers.set(path, art);
    for (const child of deck.children) visit(child, path + "::", art);
  }
  for (const deck of decks) visit(deck, "");
  latestDecks = decks;
  byPath = covers;
  for (const notify of coverListeners) notify();
}
function subscribeCovers(notify: () => void) {
  coverListeners.add(notify);
  return () => {
    coverListeners.delete(notify);
  };
}
export function useDeckCover(path: string) {
  return useSyncExternalStore(subscribeCovers, () => byPath.get(path));
}

async function readLibrary(): Promise<Library> {
  const result: Library = JSON.parse(await db.library());
  latestLibrary = result;
  publishDecks(result.decks);
  return result;
}

// Begin opening the local collection while Expo constructs its navigation stacks.
const opened = readLibrary().then(() => "", message);
let firstFocus = true;
async function library() {
  if (firstFocus) {
    firstFocus = false;
    // A shortcut can open the wizard before Home ever receives focus.
    // Once another screen has read the tree, the startup copy may predate
    // a save. Let Home read the committed collection on that first focus.
    if (latestLibrary && latestLibrary.decks === latestDecks) return latestLibrary;
  }
  return readLibrary();
}

export async function deckTree(): Promise<Deck[]> {
  const result: Deck[] = JSON.parse(await db.decks());
  publishDecks(result);
  return result;
}

export function useLibrary() {
  const error = use(opened);
  return useFocusedData(library, latestLibrary, error);
}

export function useDeckTree() {
  const error = use(opened);
  return useFocusedData(deckTree, latestDecks, error);
}

function useFocusedData<T>(load: () => Promise<T>, snapshot: T | undefined, initialError: string) {
  const [data, set] = useState<T | undefined>(snapshot);
  const [error, fail] = useState(snapshot ? "" : initialError);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    try {
      const result = await load();
      if (request.current === id) {
        set(result);
        fail("");
      }
    } catch (e) {
      if (request.current === id) fail(message(e));
    }
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const timer = setInterval(refresh, 60000);
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") void refresh();
      });
      return () => {
        ++request.current;
        clearInterval(timer);
        subscription.remove();
      };
    }, [refresh]),
  );
  return { data, error, refresh };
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
