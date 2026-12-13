import { useSourceTree } from "./use-source-tree";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { DeckRow, SavedSearch, SidebarSearch } from "@orbit/contracts";
import { useSidebar } from "@orbit/ui/components/ui/sidebar";
import { request } from "../../../lib/api";
import { useBrowserDetails } from "../use-note-fields";
import { sourceNodes, type SourceNode } from "./source-nodes";
import { SourcePanel } from "./source-panel";
import { useSidebarFocus } from "./use-sidebar-focus";
import { useSourceManagement } from "./source-management";
const catalog = (visible: boolean, signal?: AbortSignal) =>
  visible ? request("browserSidebarCatalog", {}, signal) : Promise.resolve(undefined);
function usePendingSearch(scope: string, revision: number) {
  const ticketRef = useRef(0);
  useEffect(
    () => () => {
      ticketRef.current++;
    },
    [scope, revision],
  );
  return ticketRef;
}
export function BrowserSources({
  host,
  decks,
  saved,
  labels,
  revision,
  current,
  mode,
  apply,
  disabled,
  refresh,
}: {
  host: HTMLElement | null;
  decks: DeckRow[];
  saved: SavedSearch[];
  labels: Record<string, string>;
  revision: number;
  current: string;
  mode: "cards" | "notes";
  apply: (query: string) => void;
  disabled: boolean;
  refresh: () => void;
}) {
  const management = useSourceManagement(decks, refresh);
  const tree = useSourceTree();
  const commands = useSidebarFocus(host, disabled);
  const { isMobile, setOpenMobile } = useSidebar();
  const { source, fields, error } = useBrowserDetails(catalog, !!host, revision);
  const [selection, setSelection] = useState<{ key: string; query: string }>();
  const [failure, setFailure] = useState("");
  const ticketRef = usePendingSearch(JSON.stringify([current, mode, disabled]), revision);
  async function choose(node: SourceNode, event: MouseEvent) {
    if (!node.term || disabled) return;
    const additive = event.metaKey || event.ctrlKey;
    const join: SidebarSearch["join"] = additive
      ? event.shiftKey
        ? "replace"
        : "and"
      : event.shiftKey
        ? "or"
        : "only";
    const id = ++ticketRef.current;
    setFailure("");
    try {
      const query = await request("browserSidebarSearch", {
        current,
        term: node.term,
        join,
        negate: event.altKey,
      });
      if (ticketRef.current !== id) return;
      setSelection(join === "only" && !event.altKey ? { key: node.key, query } : undefined);
      apply(query);
      if (isMobile) setOpenMobile(false);
    } catch (e) {
      if (ticketRef.current === id) setFailure((e as Error).message);
    }
  }
  return (
    <>
      {management.content}
      <span hidden data-workspace-events={commands} />
      {host &&
        createPortal(
          <SourcePanel
            move={disabled ? undefined : management.move}
            manage={disabled ? undefined : management.manage}
            tree={tree}
            source={source}
            nodes={sourceNodes(decks, saved, labels, fields?.tags ?? [], fields?.types ?? [])}
            choose={choose}
            selected={selection?.query === current ? selection.key : undefined}
            error={failure || error}
            commands={commands}
          />,
          host,
        )}
    </>
  );
}
