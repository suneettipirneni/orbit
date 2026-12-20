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
import { KeyHint } from "@orbit/ui/components/key-hint";
import { ArrowUpRight, Layers2, FolderPlus, SquarePen, Play } from "lucide-react";
import type { DeckRow } from "@orbit/contracts";
import { deckPaths } from "../../lib/deck-paths";
import { DeckMark } from "../deck-library/deck-mark";
import { screenIcons } from "./screen-icons";
import type { Screen } from "./navigation";

interface WorkspaceFinderProps {
  /** Whether the surface is currently visible. */
  open: boolean;
  /** Updates the controlled visibility. */
  setOpen: (open: boolean) => void;
  /** Decks included in this workspace finder. */
  decks: DeckRow[];
  /** Whether the desktop host is available. */
  desktop: boolean;
  /** Navigates to the requested destination. */
  navigate: (screen: Screen) => void;
  /** Starts deck creation. */
  createDeck: () => void;
  /** Starts a new note. */
  addNote: () => void;
  /** Starts a review session. */
  studyDeck: (id: number) => void;
  /** Reports the chosen item to the owner. */
  select: (id: number) => void;
  /** Updates the search text. */
  search: (query: string) => void;
}

export function WorkspaceFinder({
  open,
  setOpen,
  decks,
  desktop,
  navigate,
  select,
  createDeck,
  addNote,
  studyDeck,
  search,
}: WorkspaceFinderProps) {
  const [query, setQuery] = useState("");

  if (!open) return null;
  const term = query.trim().toLowerCase();
  const screens: Screen[] = [
    "Deck library",
    "Card browser",
    "Study sets",
    "Time Machine",
    "Statistics",
    "Note types",
    ...(desktop
      ? (["Collection media", "Collection tools", "Backups", "Sync", "Settings"] as const)
      : []),
  ];
  const pages = screens.filter((s) => s.toLowerCase().includes(term));
  const paths = deckPaths(decks);
  const matches = decks
    .map((d) => {
      const name = paths.get(d.id) ?? d.name;
      return { deck: d, path: name.replaceAll("::", " / "), name };
    })
    .filter((d) => d.path.toLowerCase().includes(term))
    .slice(0, 8);
  const actions = [
    { label: "Add note", icon: SquarePen, run: addNote },
    { label: "New deck", icon: FolderPlus, run: createDeck },
    ...decks
      .filter((deck) => deck.new + deck.learning + deck.review > 0)
      .map((deck) => ({
        label: "Study " + paths.get(deck.id),
        icon: Play,
        run: () => studyDeck(deck.id),
      })),
  ]
    .filter((action) => action.label.toLowerCase().includes(term))
    .slice(0, 5);
  function go(action: () => void) {
    setOpen(false);
    setQuery("");
    action();
  }
  return (
    <CommandDialog
      title="Search workspace"
      description="Run a command or find pages, decks, or cards."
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
          placeholder="Search or run a command…"
        />
        <CommandList>
          {actions.length > 0 && (
            <CommandGroup heading="Actions">
              {actions.map(({ label, icon: Icon, run }) => (
                <CommandItem key={label} value={"action-" + label} onSelect={() => go(run)}>
                  <Icon aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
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
              {matches.map(({ deck, path, name }) => (
                <CommandItem
                  key={deck.id}
                  value={"deck-" + deck.id}
                  onSelect={() => go(() => select(deck.id))}
                >
                  <DeckMark name={name} />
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
        <div className="flex flex-wrap items-center justify-end gap-4 border-t bg-surface px-3 py-2">
          <KeyHint keys={["↑", "↓"]}>Move</KeyHint>
          <KeyHint keys={["↵"]}>Run</KeyHint>
          <KeyHint keys={["Esc"]}>Close</KeyHint>
        </div>
      </Command>
    </CommandDialog>
  );
}
