import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { DeckArt, Library } from "@orbit/contracts";
import { DeckCover, defaultDeckArt } from "@orbit/ui/components/deck-cover";
import { itemColor } from "../../lib/item-color";
import { request } from "../../lib/api";

const Covers = createContext<ReadonlyMap<string, DeckArt>>(new Map());

export function DeckCovers({
  entries,
  children,
}: {
  entries: Library["deckCovers"];
  children: ReactNode;
}) {
  const covers = new Map(entries);
  return <Covers value={covers}>{children}</Covers>;
}

const coverChannel = "orbit-deck-covers";

export function notifyCoverChange() {
  const channel = new BroadcastChannel(coverChannel);
  channel.postMessage("refresh");
  channel.close();
}

// Detached windows can stay open while the user edits the deck in the library.
export function ReviewDeckMark({ name }: { name: string }) {
  const [entries, setEntries] = useState<Library["deckCovers"]>();
  useEffect(() => {
    const channel = new BroadcastChannel(coverChannel);
    let generation = 0;
    async function refresh() {
      const current = ++generation;
      try {
        const covers = await request("deckCovers", {});
        if (current === generation) setEntries(covers);
      } catch {
        // A missing illustration should never interrupt study.
      }
    }
    void refresh();
    channel.onmessage = refresh;
    return () => {
      generation++;
      channel.close();
    };
  }, []);
  return (
    <DeckCovers entries={entries}>
      <DeckMark name={name} />
    </DeckCovers>
  );
}

export function useDeckArt(path: string) {
  const covers = useContext(Covers);
  const saved = covers.get(path);
  let parent = path;
  while (parent.includes("::")) {
    parent = parent.slice(0, parent.lastIndexOf("::"));
    const inherited = covers.get(parent);
    if (inherited) return { saved, inherited, art: saved ?? inherited };
  }
  const inherited = defaultDeckArt(itemColor(path));
  return { saved, inherited, art: saved ?? inherited };
}

export function DeckMark({
  name,
  large = false,
  mini = !large,
}: {
  name: string;
  large?: boolean;
  mini?: boolean;
}) {
  const { art } = useDeckArt(name);
  return <DeckCover name={name.split("::").at(-1)} large={large} mini={mini} {...art} />;
}
