import type { DeckArt } from "@orbit/contracts";
import type { CardBrowserHost } from "./browser.ts";
import type { Draft } from "./editor.ts";

// Every action maps to a fixed OrbitStudy request in the collection core.
// The host serializes complete commands with remote commits and supplies
// the private media URL at display time. No SQL or backend names cross JS.
export interface StudyHost {
  /** Starts a study request on the host. */
  study(input: string): Promise<string>;
  /** Host endpoint for review media. */
  readonly studyMedia: string;
}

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

export function createStudyClient(host: StudyHost) {
  const request = (action: string, input: object = {}) =>
    host.study(JSON.stringify({ action, ...input }));
  const read = async <T>(action: string, input: object = {}): Promise<T> =>
    JSON.parse(await request(action, input));
  const browser: CardBrowserHost = {
    filterValues: (field) => read("filter", { field }),
    openCardSearch: (text, scope, deck) => request("openSearch", { text, scope, deck }),
    readCardPage: (token, offset, before, limit) =>
      request("page", { token, offset, before, limit }),
    async endSearch(token) {
      await request("endSearch", { token });
    },
  };
  return {
    ...browser,
    matchingCards: (text: string) => read<string[]>("search", { text, scope: "" }),
    async detail(id: string) {
      const detail = await read<Detail>("detail", { id });
      detail.face.media = host.studyMedia;
      return detail;
    },
    decks: () => request("decks"),
    saveCover: (id: string, cover: DeckArt | null) => request("saveCover", { id, cover }),
    libraryItems: () => request("library"),
    studyTiming: () => request("timing"),
    reviewDays: (boundaries: number[]) => request("reviewDays", { boundaries }),
    scheduledCounts: (today: number, cutoff: number) =>
      request("scheduledCounts", { today, cutoff }),
    deletionPreview: (target: "deck" | "note", id: string) => request("deletion", { target, id }),
    async confirmDeletion(target: "deck" | "note", id: string, revision: string) {
      await request("deletion", { target, id, revision });
    },
    deckSaved: (ticket: string, name: string, id: string, expected: string) =>
      read<boolean>("deckSaved", { ticket, name, id, expected }),
    submitDeck: (name: string, id: string | null, expected: string | null, ticket: string | null) =>
      request("submitDeck", { name, id, expected, ticket }),
    noteSaved: (ticket: string, draft: string) =>
      read<boolean>("noteSaved", { ticket, draft: JSON.parse(draft) }),
    submitNote: (draft: string, ticket: string | null) =>
      request("submitNote", { draft: JSON.parse(draft), ticket }),
  };
}
