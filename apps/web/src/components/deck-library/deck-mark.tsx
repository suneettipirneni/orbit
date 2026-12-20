import { useAsyncRead } from "@orbit/react-hooks";
import { useBroadcast } from "../../lib/use-broadcast";
import { createContext, useContext, useState, type ReactNode } from "react";
import {
  deckLeaf,
  nearestDeckEntry,
  parentDeckPath,
  resolveDeckArt,
  type DeckArt,
  type Library,
} from "@orbit/contracts";
import { DeckCover } from "@orbit/ui/components/deck-cover";
import { request } from "../../lib/api";

const Covers = createContext<ReadonlyMap<string, DeckArt>>(new Map());

interface DeckCoversProps {
  /** Items returned in this page. */
  entries: Library["deckCovers"];
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function DeckCovers({ entries, children }: DeckCoversProps) {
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
interface ReviewDeckMarkProps {
  /** Deck name used to resolve its path and artwork. */
  name: string;
}

function loadCovers(_: null, signal: AbortSignal) {
  return request("deckCovers", {}, signal);
}
export function ReviewDeckMark({ name }: ReviewDeckMarkProps) {
  const [revision, refresh] = useState(0);
  useBroadcast(coverChannel, () => refresh((value) => value + 1));
  // Missing artwork should never interrupt study.
  const { data: entries } = useAsyncRead(loadCovers, null, revision);
  return (
    <DeckCovers entries={entries}>
      <DeckMark name={name} />
    </DeckCovers>
  );
}

export function useDeckArt(path: string) {
  const covers = useContext(Covers);
  const saved = covers.get(path);
  const parent = nearestDeckEntry(covers, parentDeckPath(path));
  const inherited = resolveDeckArt(path, parent);
  return { saved, inherited, art: saved ?? inherited };
}

interface DeckMarkProps {
  /** Deck name used to resolve its path and artwork. */
  name: string;
  /** Use the larger presentation. */
  large?: boolean;
  /** Use the compact artwork variant. */
  mini?: boolean;
}

export function DeckMark({ name, large = false, mini = !large }: DeckMarkProps) {
  const { art } = useDeckArt(name);
  return <DeckCover name={deckLeaf(name)} large={large} mini={mini} {...art} />;
}
