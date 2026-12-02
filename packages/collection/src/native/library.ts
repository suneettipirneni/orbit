import type { CoreCollection } from "@orbit/anki-core";
import type { DeckRow, Commands } from "@orbit/contracts";
import { config, setConfig } from "./config.ts";

interface DeckNode {
  deckId: string;
  name: string;
  children: DeckNode[];
  newCount: number;
  learnCount: number;
  reviewCount: number;
  totalIncludingChildren: number;
  filtered: boolean;
}

export function studyTiming(core: CoreCollection) {
  const { daysElapsed, nextDayAt } = core.invoke<{ daysElapsed: number; nextDayAt: string }>(
    "SchedTimingToday",
  );
  return { today: daysElapsed, cutoff: Number(nextDayAt) };
}

export function libraryCommands(core: CoreCollection, profile: string, legacySidebar = false) {
  return {
    library(): Commands["library"]["output"] {
      const decks: DeckRow[] = [];
      function visit(nodes: DeckNode[], parentId: number | null, depth: number) {
        for (const node of nodes) {
          const id = Number(node.deckId);
          decks.push({
            id,
            name: node.name,
            depth,
            parentId,
            new: node.newCount,
            learning: node.learnCount,
            review: node.reviewCount,
            total: node.totalIncludingChildren,
            filtered: node.filtered,
          });
          visit(node.children, id, depth + 1);
        }
      }
      visit(
        core.invoke<DeckNode>("DeckTree", { now: Math.floor(Date.now() / 1000) }).children,
        null,
        0,
      );
      const { cutoff } = studyTiming(core);
      const start = new Date(cutoff * 1000);
      start.setDate(start.getDate() - 1);
      const [[count, ms]] = core.query(
        "SELECT count(*), coalesce(sum(time),0) FROM revlog WHERE id>=? AND ease>0",
        [+start],
      );
      const searches = config<Record<string, string>>(core, "savedFilters", {});
      return {
        nextDayAt: cutoff,
        profile,
        decks,
        reviewed: Number(count),
        reviewMinutes: Math.round(Number(ms) / 60000),
        flagLabels: config(core, "flagLabels", {}),
        pinnedDecks: config(core, "orbitPinnedDecks", []),
        sidebarCollapsed: config(core, "orbitSidebarCollapsed", legacySidebar),
        savedSearches: Object.entries(searches)
          .filter(([, v]) => typeof v === "string")
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, query]) => ({ name, query })),
      };
    },
    createDeck({ name }: { name: string }) {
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
      return { id: Number(core.invoke<{ id: string }>("AddDeck", deck).id) };
    },
    pinDeck({ deckId, pinned }: Commands["pinDeck"]["input"]) {
      core.invoke("GetDeck", { did: deckId });
      const ids = config<number[]>(core, "orbitPinnedDecks", []).filter((id) => id !== deckId);
      if (pinned) ids.push(deckId);
      setConfig(core, "orbitPinnedDecks", ids);
      return null;
    },
    setSidebar({ collapsed }: { collapsed: boolean }) {
      setConfig(core, "orbitSidebarCollapsed", collapsed);
      return null;
    },
  };
}
