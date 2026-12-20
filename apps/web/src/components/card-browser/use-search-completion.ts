import { useFilterValues } from "@orbit/study-sync/react";

import { useLayoutEffect, type KeyboardEvent, useId, useRef, useState } from "react";
import { useSearchHistory } from "./use-search-history";
import type { BrowserMode } from "./use-card-search";
import { useSearchShortcut } from "../../lib/use-search-shortcut";
import { request } from "../../lib/api";
import {
  completeTerm,
  completionTarget,
  removeSearchTerm,
  searchSuggestions,
  searchParts,
  type SearchTerm,
  searchTerms,
  type Suggestion,
} from "./search-query";
import type { BrowserFilters } from "./filters/use-browser-filters";
import type { DeckRow } from "@orbit/contracts";
import { deckPaths } from "../../lib/deck-paths";

export interface SearchInputProps {
  /** Decks included in this search input. */
  decks?: DeckRow[];
  /** Conditions applied to the visible results. */
  filters: BrowserFilters;
  /** Determines how to interpret the current input. */
  mode: BrowserMode | "changes";
  /** Search expression used to select matching records. */
  query: string;
  /** Unsaved changes being edited. */
  draft: string;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Updates the search text before submission. */
  onDraft: (value: string) => void;
  /** Applies the submitted search expression. */
  onSearch: (value: string) => void;
}

export function useSearchCompletion({
  decks,
  filters,
  mode,
  query,
  draft,
  disabled,
  onDraft,
  onSearch,
}: SearchInputProps) {
  const input = useSearchShortcut("browser");
  const changes = mode === "changes";
  const { history, load } = useSearchHistory(changes);
  const [historyOpen, setHistoryOpen] = useState(false);
  const id = useId();
  const [cursor, setCursor] = useState<{
    draft: string;
    caret: number;
    index: number;
    end?: number;
    anchor?: HTMLButtonElement;
  }>();
  const terms = searchTerms(draft);
  const [editing, setEditing] = useState<"term" | "query">();
  const { parts, prefix, join } = searchParts(draft, terms, editing);
  const hasDeckIds = parts.some(({ term }) => term.key === "did");
  const deckNames = hasDeckIds && decks ? deckPaths(decks) : undefined;
  const last = parts.at(-1)?.term;
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (draft && prefix && row.current && document.activeElement === input.current)
      row.current.scrollTop = row.current.scrollHeight;
  }, [input, draft, prefix]);
  function replace(start: number, end: number, value: string) {
    const next = draft.slice(0, start) + value + draft.slice(end);
    setCursor(undefined);
    setEditing(undefined);
    if (draft.trim() === query) onSearch(next.trim());
    else onDraft(next);
    input.current?.focus();
  }
  function edit(start: number, end: number, anchor?: HTMLButtonElement) {
    const field = input.current;
    if (!field || disabled) return;
    const target = completionTarget(draft, terms, start, end);
    // Keep the surrounding chips in place while picking a replacement. Free
    // typing or moving the selection reveals the full editable query.
    const picker =
      anchor && target && (target.collection || searchSuggestions(target, [], changes).length);
    setEditing(picker ? undefined : "query");
    field.focus();
    field.setSelectionRange(start, end);
    setCursor({ draft, caret: start, end, index: -1, anchor: picker ? anchor : undefined });
  }
  function remove(term: SearchTerm, index: number) {
    if (disabled) return;
    setCursor(undefined);
    setEditing(undefined);
    const next = removeSearchTerm(draft, term);
    if (draft.trim() !== query) onDraft(next);
    else if (filters.current) filters.remove(index);
    else onSearch(next);
    input.current?.focus();
  }
  const target =
    cursor?.draft === draft && !disabled
      ? completionTarget(draft, terms, cursor.caret, cursor.end)
      : undefined;
  const { data: names, error } = useFilterValues(target?.collection, (field, signal) =>
    request("browserFilterValues", { field }, signal),
  );
  const items = target ? searchSuggestions(target, names, changes) : [];
  const status =
    target?.collection && !items.length
      ? error
        ? "Could not load suggestions"
        : !names
          ? "Loading…"
          : "No matches"
      : undefined;
  const open = !!(items.length || status);
  const active = cursor?.index ?? -1;
  function suggest(field: HTMLInputElement) {
    const caret = field.selectionStart;
    setCursor(
      caret !== null && caret === field.selectionEnd
        ? { draft: field.value, caret, index: -1 }
        : undefined,
    );
  }
  function change(field: HTMLInputElement, pasted: boolean, composing: boolean) {
    if (
      prefix &&
      prefix === draft.length &&
      !/\s$/.test(draft) &&
      field.value.startsWith(draft) &&
      /^\S/.test(field.value.slice(prefix))
    ) {
      field.setRangeText(" ", prefix, prefix, "preserve");
    }
    onDraft(field.value);
    if (composing) return;
    if (!field.value || pasted) {
      setCursor(undefined);
      setEditing(undefined);
      if (pasted && field.value.endsWith(":")) suggest(field);
    } else {
      setEditing(field.selectionStart === field.value.length ? "term" : "query");
      suggest(field);
    }
  }
  function choose(item: Suggestion) {
    const field = input.current;
    if (!target || !field) return;
    field.setRangeText(completeTerm(draft, target, item), target.start, target.end, "end");
    onDraft(field.value);
    if (item.complete) {
      field.setSelectionRange(field.value.length, field.value.length);
      setEditing(undefined);
      setCursor(undefined);
    } else {
      if (cursor?.anchor) setEditing("query");
      suggest(field);
    }
  }
  function openHistory(open: boolean) {
    setCursor(undefined);
    setHistoryOpen(open);
    if (open) load();
  }
  function submit(query: string) {
    if (disabled) return;
    setCursor(undefined);
    setEditing(undefined);
    onSearch(query);
    if (query) load(query);
  }
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || disabled) return;
    const { key } = event;
    if (key === "Escape") {
      event.preventDefault();
      if (cursor?.anchor) event.currentTarget.setSelectionRange(draft.length, draft.length);
      setCursor(undefined);
      if (!open) {
        setEditing(undefined);
        onDraft(query);
      }
    } else if (event.ctrlKey && key === " ") {
      event.preventDefault();
      suggest(event.currentTarget);
    } else if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
      if (
        key === "Backspace" &&
        last?.key &&
        !join &&
        event.currentTarget.selectionStart === prefix &&
        event.currentTarget.selectionEnd === prefix
      ) {
        event.preventDefault();
        setCursor(undefined);
        setEditing(undefined);
        onDraft(removeSearchTerm(draft, last));
      } else if ((key === "ArrowDown" || key === "ArrowUp") && items.length && cursor) {
        event.preventDefault();
        const index =
          key === "ArrowDown"
            ? (active + 1) % items.length
            : (active <= 0 ? items.length : active) - 1;
        setCursor({ ...cursor, index });
      } else if (key === "ArrowDown" && !open) {
        event.preventDefault();
        openHistory(true);
      } else if ((key === "Tab" && items.length) || (key === "Enter" && items[active])) {
        event.preventDefault();
        choose(items[Math.max(0, active)]);
      }
    }
  }
  // Keep the popup and its ARIA references on the same active item.
  return {
    input,
    row,
    terms,
    prefix,
    cursor,
    setCursor,
    setEditing,
    suggest,
    change,
    submit,
    handleKeyDown,
    chips: {
      deckNames,
      changes,
      query: draft,
      parts,
      trailing: join,
      selected: open && cursor?.anchor ? cursor.caret : undefined,
      replace,
      disabled,
      edit,
      remove,
    },
    historyMenu: { open: historyOpen, onOpenChange: openHistory, history, input, onSearch: submit },
    controls: open ? id : undefined,
    activeDescendant: items[active] ? id + "-" + active : undefined,
    suggestions:
      open && target
        ? {
            id,
            items,
            active,
            choose,
            status,
            input,
            anchor: cursor?.anchor,
            field: target.key,
            offset: target.key ? target.valueStart : target.start,
          }
        : undefined,
  };
}
