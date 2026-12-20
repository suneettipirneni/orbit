import type { CoreCollection } from "@orbit/anki-core";
import { deckNames } from "./decks/branches.ts";
import { validDeckArt, type DeckArt, type Commands } from "@orbit/contracts";
import { config, setConfig } from "./config.ts";

import {
  studyBoundaries,
  withCovers,
  workspaceDecks,
  type Deck,
  type ReviewTotals,
} from "@orbit/study-sync/home";

export function studyTiming(core: CoreCollection) {
  const { daysElapsed, nextDayAt } = core.invoke<{ daysElapsed: number; nextDayAt: string }>(
    "SchedTimingToday",
  );
  return { today: daysElapsed, cutoff: Number(nextDayAt) };
}

export function libraryCommands(
  core: CoreCollection,
  profile: string,
  legacySidebar = false,
  outlook?: (today: number, cutoff: number) => string,
) {
  // Persist by ID so artwork follows a deck through moves and renames. Review
  // windows and the card browser only have canonical paths, so resolve on read.
  function savedCovers() {
    const raw = config<Record<string, unknown>>(core, "orbitDeckCovers", {});
    const covers: Record<number, DeckArt> = {};
    for (const [id, art] of Object.entries(raw ?? {})) {
      if (!Number.isSafeInteger(+id) || +id <= 0) continue;
      if (validDeckArt(art)) covers[+id] = art;
      else if (
        art &&
        typeof art === "object" &&
        "sky" in art &&
        "face" in art &&
        "tone" in art &&
        "scene" in art
      ) {
        // Retain the palette and scenery of covers saved with the earlier editor.
        const cover = { tone: art.tone, scene: art.scene, symbol: "none", lettering: "hidden" };
        if (validDeckArt(cover)) covers[+id] = cover;
      }
    }
    return covers;
  }
  function deckCovers(): Commands["deckCovers"]["output"] {
    const covers = savedCovers();
    if (!Object.keys(covers).length) return [];
    return deckNames(core)
      .filter(({ id }) => covers[id])
      .map(({ id, path }) => [path, covers[id]]);
  }
  function writeCover(deckId: number, art: DeckArt | null) {
    const covers = savedCovers();
    if (art === null) delete covers[deckId];
    else covers[deckId] = art;
    setConfig(core, "orbitDeckCovers", covers, true);
  }
  return {
    deckCovers,
    setDeckCover({ deckId, art }: Commands["setDeckCover"]["input"]) {
      core.invoke("GetDeck", { did: deckId });
      writeCover(deckId, art);
      return null;
    },
    library(): Commands["library"]["output"] {
      const tree = core.invoke<Deck>("DeckTree", { now: Math.floor(Date.now() / 1000) });
      const { today, cutoff } = studyTiming(core);
      const [day] = core.invoke<ReviewTotals[]>("OrbitSync", {
        action: "reviewDays",
        boundaries: studyBoundaries(cutoff, 1),
      });
      const searches = config<Record<string, string>>(core, "savedFilters", {});
      return {
        nextDayAt: cutoff,
        ...(outlook && { outlookRevision: outlook(today, cutoff) }),
        profile,
        ...workspaceDecks(withCovers(tree.children, savedCovers())),
        reviewed: day.ratings.reduce((total, count) => total + count, 0),
        reviewMinutes: Math.round(day.milliseconds / 60000),
        flagLabels: config(core, "flagLabels", {}),
        pinnedDecks: config(core, "orbitPinnedDecks", []),
        sidebarCollapsed: config(core, "orbitSidebarCollapsed", legacySidebar),
        savedSearches: Object.entries(searches)
          .filter(([, v]) => typeof v === "string")
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, query]) => ({ name, query })),
      };
    },
    createDeck({ name, art }: Commands["createDeck"]["input"]) {
      if (art !== undefined && !validDeckArt(art)) throw Error("Choose a valid deck cover.");
      name = name.trim();
      if (!name || [...name].length > 256 || name.split("::").some((part) => !part.trim()))
        throw Error("Enter a valid deck name.");
      try {
        core.invoke("GetDeckIdByName", { val: name });
        throw Error("A deck with that name already exists.");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ANKI_NOT_FOUND_ERROR") throw error;
      }
      const deck = core.invoke<{ name: string }>("NewDeck");
      deck.name = name;
      const id = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
      if (art) {
        // SetConfigJsonNoUndo clears collection history. Group the cover with Add Deck instead.
        const { lastStep } = core.invoke<{ lastStep: number }>("GetUndoStatus");
        try {
          writeCover(id, art);
        } catch (error) {
          core.invoke("Undo");
          throw error;
        }
        core.invoke("MergeUndoEntries", { val: lastStep });
      }
      return { id };
    },
    pinDeck({ deckId, pinned }: Commands["pinDeck"]["input"]) {
      core.invoke("GetDeck", { did: deckId });
      const ids = config<number[]>(core, "orbitPinnedDecks", []).filter((id) => id !== deckId);
      if (pinned) ids.push(deckId);
      setConfig(core, "orbitPinnedDecks", ids);
      return null;
    },
    setSidebar({ collapsed }: { collapsed: boolean }) {
      // A rapid collapse/expand can cancel the first write. Avoid turning
      // the unchanged preference into a config commit and library reload.
      if (config(core, "orbitSidebarCollapsed", legacySidebar) !== collapsed)
        setConfig(core, "orbitSidebarCollapsed", collapsed);
      return null;
    },
  };
}
