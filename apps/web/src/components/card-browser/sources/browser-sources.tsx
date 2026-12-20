import { useLatestRequest } from "@orbit/react-hooks";
import type { useStudySets } from "../../study-sets/use-study-sets";
import { useSourceTree } from "./use-source-tree";
import { createPortal } from "react-dom";
import { useState, type MouseEvent } from "react";
import type { DeckRow, SavedSearch, SidebarSearch } from "@orbit/contracts";
import { useSidebar } from "@orbit/ui/components/ui/sidebar";
import { request } from "../../../lib/api";
import type { BrowserCache } from "../browser-cache";
import { useBrowserDetails } from "../use-note-fields";
import { sourceNodes, type SourceNode } from "./source-nodes";
import { SourcePanel } from "./source-panel";
import { useSidebarFocus } from "./use-sidebar-focus";
import { useSourceManagement } from "./source-management";
interface BrowserSourcesProps {
  /** Study sets available to the current profile. */
  sets: ReturnType<typeof useStudySets>;
  /** Element that receives the mounted content. */
  host: HTMLElement | null;
  /** Decks included in this browser sources. */
  decks: DeckRow[];
  /** Saved searches available in the current profile. */
  saved: SavedSearch[];
  /** Display text indexed by the corresponding key. */
  labels: Record<string, string>;
  /** Resources retained for reuse across renders. */
  cache: BrowserCache;
  /** Value in effect when this snapshot was taken. */
  current: string;
  /** Determines how to interpret the current input. */
  mode: "cards" | "notes";
  /** Commits the current choices. */
  apply: (query: string) => void;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reloads the current view after a change. */
  refresh: () => void;
}

export function BrowserSources({
  host,
  sets,
  decks,
  saved,
  labels,
  cache,
  current,
  mode,
  apply,
  disabled,
  refresh,
}: BrowserSourcesProps) {
  const management = useSourceManagement(decks, refresh);
  const tree = useSourceTree();
  const commands = useSidebarFocus(host, disabled);
  const { isMobile, setOpenMobile } = useSidebar();
  const { source, fields, error } = useBrowserDetails(
    cache.sidebar,
    !!host,
    cache.revision,
    host ? cache.sidebarSnapshot() : undefined,
  );
  const [selection, setSelection] = useState<{ key: string; query: string }>();
  const [failure, setFailure] = useState("");
  const scope = JSON.stringify([current, mode, disabled, cache.revision]);
  const pending = useLatestRequest(scope);
  async function choose(node: SourceNode, event: MouseEvent) {
    if (disabled) return;
    if (node.setId) {
      pending.cancel();
      setFailure("");
      setSelection(undefined);
      await sets.openSource(node.setId);
      if (isMobile) setOpenMobile(false);
      return;
    }
    if (!node.term) return;
    const additive = event.metaKey || event.ctrlKey;
    const join: SidebarSearch["join"] = additive
      ? event.shiftKey
        ? "replace"
        : "and"
      : event.shiftKey
        ? "or"
        : "only";
    const signal = pending.begin();
    setFailure("");
    try {
      const query = await request(
        "browserSidebarSearch",
        {
          current,
          term: node.term,
          join,
          negate: event.altKey,
        },
        signal,
      );
      if (signal.aborted) return;
      setSelection(join === "only" && !event.altKey ? { key: node.key, query } : undefined);
      apply(join === "only" ? query : sets.wrap(query));
      if (isMobile) setOpenMobile(false);
    } catch (e) {
      if (!signal.aborted) setFailure((e as Error).message);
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
            nodes={sourceNodes(
              decks,
              saved,
              labels,
              fields?.tags ?? [],
              fields?.types ?? [],
              sets.info?.sets,
            )}
            choose={choose}
            selected={
              sets.active
                ? "set:" + sets.active.id
                : selection?.query === current
                  ? selection.key
                  : undefined
            }
            error={failure || error}
            commands={commands}
          />,
          host,
        )}
    </>
  );
}
