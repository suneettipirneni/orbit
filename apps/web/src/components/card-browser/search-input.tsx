import { useEffectEvent, useLayoutEffect } from "react";
import { SearchHistoryMenu } from "./search-history-menu";
import { X, Search } from "lucide-react";
import {
  InputGroupButton,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@orbit/ui/components/ui/input-group";
import { Kbd } from "@orbit/ui/components/ui/kbd";
import { SearchChips } from "./search-chips";
import { SearchHighlights } from "./search-highlights";
import { SearchSuggestions } from "./search-suggestions";

import { useSearchCompletion, type SearchInputProps } from "./use-search-completion";
export function SearchInput(props: SearchInputProps) {
  const { mode, query, draft, onDraft, onSearch } = props;
  const {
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
    chips,
    historyMenu,
    controls,
    activeDescendant,
    suggestions,
  } = useSearchCompletion(props);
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
          <SearchChips {...chips}>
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
                aria-controls={controls}
                aria-activedescendant={activeDescendant}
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
                onKeyDown={handleKeyDown}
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
          <SearchHistoryMenu {...historyMenu} />
        </InputGroupAddon>
      </InputGroup>
      {suggestions && <SearchSuggestions {...suggestions} />}
    </form>
  );
}
