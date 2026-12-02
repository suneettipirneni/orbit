import { useState } from "react";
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

interface Props {
  mode: BrowserMode;
  query: string;
  draft: string;
  disabled: boolean;
  onDraft: (value: string) => void;
  onSearch: (value: string) => void;
}

export function SearchInput({ mode, query, draft, disabled, onDraft, onSearch }: Props) {
  const input = useSearchShortcut();
  const { history, load } = useSearchHistory();
  const [historyOpen, setHistoryOpen] = useState(false);
  function openHistory(open: boolean) {
    setHistoryOpen(open);
    if (open) load();
  }
  function submit(query: string) {
    if (disabled) return;
    onSearch(query);
    if (query) load(query);
  }
  const pending = draft.trim() !== query;
  return (
    <form
      role="search"
      className="card-search @container/search"
      onSubmit={(event) => {
        event.preventDefault();
        submit(draft.trim());
      }}
    >
      <InputGroup>
        <InputGroupInput
          type="search"
          ref={input}
          id="card-search"
          aria-label={"Search " + mode}
          placeholder={"Search " + mode + "…"}
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              openHistory(true);
            }
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onDraft(query);
            }
          }}
        />
        <InputGroupAddon>
          <InputGroupButton
            type="submit"
            size="icon-xs"
            aria-label="Submit search"
            title="Submit search"
          >
            <Search aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
        <InputGroupAddon align="inline-end">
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
    </form>
  );
}
