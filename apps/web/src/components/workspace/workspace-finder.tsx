import {
  CommandDialog,
  Command,
  CommandGroup,
  CommandInput,
  CommandList,
  CommandItem,
  CommandShortcut,
} from "@orbit/ui/components/ui/command";
import { useState } from "react";
import { ArrowUpRight, Layers2 } from "lucide-react";
import type { DeckRow } from "@orbit/contracts";
import { DeckMark } from "../deck-library/deck-mark";
import { screenIcons } from "./screen-icons";
import type { Screen } from "./navigation";

export function WorkspaceFinder({
  open,
  setOpen,
  decks,
  desktop,
  navigate,
  select,
  search,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  decks: DeckRow[];
  desktop: boolean;
  navigate: (screen: Screen) => void;
  select: (id: number) => void;
  search: (query: string) => void;
}) {
  const [query, setQuery] = useState("");

  const term = query.trim().toLowerCase();
  const screens: Screen[] = [
    "Deck library",
    "Card browser",
    "Statistics",
    "Note types",
    ...(desktop
      ? (["Collection media", "Collection tools", "Backups", "Sync", "Settings"] as const)
      : []),
  ];
  const pages = screens.filter((s) => s.toLowerCase().includes(term));
  const paths = new Map<number, string>();
  const matches = decks
    .map((d) => {
      const parent = d.parentId !== null ? paths.get(d.parentId) : "";
      const path = parent ? parent + " / " + d.name : d.name;
      paths.set(d.id, path);
      return { deck: d, path };
    })
    .filter((d) => d.path.toLowerCase().includes(term))
    .slice(0, 8);
  function go(action: () => void) {
    setOpen(false);
    setQuery("");
    action();
  }
  return (
    <CommandDialog
      title="Search workspace"
      description="Find pages, decks, or cards."
      open={open}
      disablePointerDismissal
      onOpenChange={(open) => {
        setOpen(open);
        if (open) return;
        setQuery("");
      }}
    >
      <Command label="Search workspace" shouldFilter={false}>
        <CommandInput
          autoFocus
          aria-label="Find pages, decks or cards"
          value={query}
          onValueChange={setQuery}
          placeholder="Find pages, decks or cards…"
        />
        <CommandList>
          {pages.length > 0 && (
            <CommandGroup heading="Pages">
              {pages.map((page) => {
                const Icon = screenIcons[page];
                return (
                  <CommandItem key={page} value={page} onSelect={() => go(() => navigate(page))}>
                    <Icon />
                    {page}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}
          {matches.length > 0 && (
            <CommandGroup heading="Decks">
              {matches.map(({ deck, path }) => (
                <CommandItem
                  key={deck.id}
                  value={"deck-" + deck.id}
                  onSelect={() => go(() => select(deck.id))}
                >
                  <DeckMark name={path} />
                  <span className="truncate">{path}</span>
                  <CommandShortcut className="shrink-0 tabular-nums">{deck.total}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {term && (
            <CommandGroup>
              <CommandItem value="search-all-cards" onSelect={() => go(() => search(query.trim()))}>
                <Layers2 />
                <span className="truncate">Search cards for “{query.trim()}”</span>
                <CommandShortcut>
                  <ArrowUpRight />
                </CommandShortcut>
              </CommandItem>
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
