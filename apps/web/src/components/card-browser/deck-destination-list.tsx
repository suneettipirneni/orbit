import { ResultMessage } from "@orbit/ui/components/result-message";
import { Search } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { FieldSet, FieldLegend } from "@orbit/ui/components/ui/field";
import { RadioGroup } from "@orbit/ui/components/ui/radio-group";
import { useState } from "react";
import { isSubdeck, parentDeckPath, type MoveDestination } from "@orbit/contracts";

import { DestinationRow } from "./destination-row";

interface Props {
  /** Decks included in this deck destination list. */
  decks: MoveDestination[];
  /** Current selection in the deck destination list. */
  selected?: number;
  /** Reports the chosen item to the owner. */
  select: (id: number | undefined) => void;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
}
export function DeckDestinationList({ decks, selected, select, disabled }: Props) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const filter = query.trim().toLowerCase();
  const matches = decks.filter((deck) => deck.path.toLowerCase().includes(filter));
  const parents = new Set(decks.map((deck) => parentDeckPath(deck.path)));
  const hidden = new Set<string>();
  const rows = matches.filter((deck) => {
    if (filter) return true;
    const parent = parentDeckPath(deck.path);
    if (parent === undefined) return true;
    if (!collapsed.has(parent) && !hidden.has(parent)) return true;
    hidden.add(deck.path);
    return false;
  });
  function toggle(path: string) {
    const next = new Set(collapsed);
    if (next.has(path)) next.delete(path);
    else {
      next.add(path);
      const current = decks.find((d) => d.id === selected);
      if (current && isSubdeck(current.path, path)) select(undefined);
    }
    setCollapsed(next);
  }
  return (
    <div className="destination-list">
      <InputGroup className="search">
        <InputGroupInput
          type="search"
          placeholder="Find deck"
          aria-label="Find destination deck"
          value={query}
          onChange={(e) => {
            const value = e.target.value;
            setQuery(value);
            const current = decks.find((d) => d.id === selected);
            if (current && !current.path.toLowerCase().includes(value.trim().toLowerCase()))
              select(undefined);
          }}
          disabled={disabled}
        />
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
      </InputGroup>
      <FieldSet disabled={disabled}>
        <FieldLegend className="sr-only">Destination deck</FieldLegend>
        <div className="destination-heading">
          <strong>Local collection</strong>
          <span>
            {matches.length} {matches.length === 1 ? "deck" : "decks"}
          </span>
        </div>
        <RadioGroup
          name="destination"
          aria-label="Destination deck"
          className="gap-0"
          disabled={disabled}
          value={selected ?? null}
          onValueChange={select}
        >
          {rows.map((deck) => (
            <DestinationRow
              key={deck.id}
              deck={deck}
              depth={filter ? 0 : deck.path.split("::").length - 1}
              showPath={!!filter}
              expanded={!filter && parents.has(deck.path) ? !collapsed.has(deck.path) : undefined}
              toggle={() => toggle(deck.path)}
            />
          ))}
        </RadioGroup>
        {!rows.length && <ResultMessage>No matching decks.</ResultMessage>}
      </FieldSet>
    </div>
  );
}
