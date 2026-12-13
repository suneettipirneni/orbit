import { useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SearchHistoryMenu } from "./search-history-menu";
import { useSearchHistory } from "./use-search-history";
import { X, Search } from "lucide-react";
import {
  InputGroupButton,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@orbit/ui/components/ui/input-group";
import { Kbd } from "@orbit/ui/components/ui/kbd";
import type { BrowserMode } from "./use-card-search";
import { useSearchShortcut } from "./use-search-shortcut";
import { request } from "../../lib/api";
import { useBrowserDetails } from "./use-note-fields";
import {
  completeTerm,
  completionTarget,
  removeSearchTerm,
  searchSuggestions,
  searchParts,
  type SearchTerm,
  searchTerms,
  type CollectionField,
  type Suggestion,
} from "./search-query";
import type { BrowserFilters } from "./filters/use-browser-filters";
import type { DeckRow } from "@orbit/contracts";
import { deckPaths } from "../../lib/deck-paths";
import { SearchChips } from "./search-chips";
import { SearchHighlights } from "./search-highlights";
import { SearchSuggestions } from "./search-suggestions";

const loadNames = (field: CollectionField | undefined, signal: AbortSignal) =>
  field ? request("browserFilterValues", { field }, signal) : Promise.resolve(undefined);

interface Props {
  decks?: DeckRow[];
  filters: BrowserFilters;
  mode: BrowserMode | "changes";
  query: string;
  draft: string;
  disabled: boolean;
  onDraft: (value: string) => void;
  onSearch: (value: string) => void;
}

export function SearchInput({
  decks,
  filters,
  mode,
  query,
  draft,
  disabled,
  onDraft,
  onSearch,
}: Props) {
  const input = useSearchShortcut();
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
  const terms = useMemo(() => searchTerms(draft), [draft]);
  const [editing, setEditing] = useState<"term" | "query">();
  const { parts, prefix, join } = useMemo(
    () => searchParts(draft, terms, editing),
    [draft, terms, editing],
  );
  const hasDeckIds = parts.some(({ term }) => term.key === "did");
  const deckNames = useMemo(
    () => (hasDeckIds && decks ? deckPaths(decks) : undefined),
    [hasDeckIds, decks],
  );
  const last = parts.at(-1)?.term;
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (row.current && document.activeElement === input.current)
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
  const { fields: names, error } = useBrowserDetails(loadNames, target?.collection, undefined);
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
  // During a View Transition snapshot React can temporarily pause synthetic
  // events. Never let a native form navigation reload the workspace, and
  // submit the live input even when the last edit hasn't committed yet.
  const handleSubmit = useEffectEvent((event: SubmitEvent) => {
    event.preventDefault();
    submit(input.current?.value.trim() ?? "");
  });
  useLayoutEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    form.addEventListener("submit", handleSubmit);
    return () => form.removeEventListener("submit", handleSubmit);
  }, [input]);
  const pending = draft.trim() !== query;
  return (
    <form role="search" className="card-search @container/search">
      <InputGroup className="h-auto min-h-control">
        <div ref={row} className="search-parts">
          <SearchChips
            deckNames={deckNames}
            changes={changes}
            query={draft}
            parts={parts}
            trailing={join}
            selected={open && cursor?.anchor ? cursor.caret : undefined}
            replace={replace}
            disabled={disabled}
            edit={edit}
            remove={remove}
          >
            <div className="search-tail">
              <span aria-hidden="true" className="search-measure">
                {draft.slice(prefix)}
              </span>
              <InputGroupInput
                type="search"
                ref={input}
                id="card-search"
                className="absolute block h-6 px-0 py-0 text-control md:text-control"
                aria-label={"Search " + mode}
                aria-autocomplete="list"
                aria-haspopup="listbox"
                aria-controls={open ? id : undefined}
                aria-activedescendant={items[active] ? id + "-" + active : undefined}
                autoComplete="off"
                spellCheck={false}
                placeholder={"Search " + mode + "…"}
                value={draft}
                onBlur={() => {
                  setCursor(undefined);
                  setEditing(undefined);
                }}
                onClick={(event) => {
                  const field = event.currentTarget;
                  // Keep Down available for recent searches until typing or Ctrl+Space.
                  if (!field.value) return;
                  if (
                    prefix &&
                    prefix === draft.length &&
                    !/\s$/.test(draft) &&
                    field.selectionStart === prefix
                  ) {
                    onDraft(draft + " ");
                    setCursor({ draft: draft + " ", caret: prefix + 1, index: -1 });
                  } else suggest(field);
                }}
                onSelect={(event) => {
                  // Selecting a completion can move the caret in the same event as
                  // the keystroke. Compare against the newly queued position.
                  const { selectionStart, selectionEnd } = event.currentTarget;
                  if (
                    cursor?.anchor &&
                    selectionStart === cursor.caret &&
                    selectionEnd === cursor.end
                  )
                    return;
                  if (
                    selectionStart !== null &&
                    selectionStart < prefix &&
                    event.currentTarget.value === draft
                  )
                    setEditing("query");
                  setCursor((current) =>
                    current?.caret === selectionStart &&
                    (current.end ?? selectionStart) === selectionEnd
                      ? current
                      : undefined,
                  );
                }}
                onCompositionStart={() => setCursor(undefined)}
                onCompositionEnd={(event) => suggest(event.currentTarget)}
                onPaste={(event) => {
                  // Single-line inputs strip line breaks, which would join adjacent filters.
                  const text = event.clipboardData.getData("text/plain");
                  if (!/[\r\n]/.test(text)) return;
                  event.preventDefault();
                  const field = event.currentTarget;
                  field.setRangeText(
                    text.replace(/[\r\n]+/g, " "),
                    field.selectionStart!,
                    field.selectionEnd!,
                    "end",
                  );
                  change(field, true, false);
                }}
                onChange={(event) => {
                  const native = event.nativeEvent as InputEvent;
                  change(
                    event.currentTarget,
                    native.inputType === "insertFromPaste",
                    native.isComposing,
                  );
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || disabled) return;
                  const { key } = event;
                  if (key === "Escape") {
                    event.preventDefault();
                    if (cursor?.anchor)
                      event.currentTarget.setSelectionRange(draft.length, draft.length);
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
                    } else if (
                      (key === "ArrowDown" || key === "ArrowUp") &&
                      items.length &&
                      cursor
                    ) {
                      event.preventDefault();
                      const index =
                        key === "ArrowDown"
                          ? (active + 1) % items.length
                          : (active <= 0 ? items.length : active) - 1;
                      setCursor({ ...cursor, index });
                    } else if (key === "ArrowDown" && !open) {
                      event.preventDefault();
                      openHistory(true);
                    } else if (
                      (key === "Tab" && items.length) ||
                      (key === "Enter" && items[active])
                    ) {
                      event.preventDefault();
                      choose(items[Math.max(0, active)]);
                    }
                  }
                }}
              />
              {/* The input ref must be mounted before measuring an initial filter. */}
              <SearchHighlights input={input} terms={terms} query={draft} prefix={prefix} />
            </div>
          </SearchChips>
        </div>
        <InputGroupAddon className="mt-[3px] self-start py-0">
          <InputGroupButton
            type="submit"
            size="icon-xs"
            aria-label="Submit search"
            title="Submit search"
          >
            <Search aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
        <InputGroupAddon className="mt-[3px] self-start py-0" align="inline-end">
          {pending && (
            <Kbd aria-hidden="true" className="@max-[220px]/search:hidden">
              ↵
            </Kbd>
          )}
          {draft || query ? (
            <InputGroupButton
              size="icon-xs"
              aria-label="Clear search"
              onClick={() => {
                onDraft("");
                onSearch("");
                input.current?.focus();
              }}
            >
              <X />
            </InputGroupButton>
          ) : (
            <Kbd aria-hidden="true" className="@max-[220px]/search:hidden">
              /
            </Kbd>
          )}
          <SearchHistoryMenu
            open={historyOpen}
            onOpenChange={openHistory}
            history={history}
            input={input}
            onSearch={submit}
          />
        </InputGroupAddon>
      </InputGroup>
      {open && target && (
        <SearchSuggestions
          id={id}
          items={items}
          active={active}
          choose={choose}
          status={status}
          input={input}
          anchor={cursor?.anchor}
          field={target.key}
          offset={target.key ? target.valueStart : target.start}
        />
      )}
    </form>
  );
}
