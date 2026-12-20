import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { FilterIcon } from "./search-suggestions";
import {
  chipLabel,
  filters,
  tokenTone,
  type Conjunction,
  type SearchPart,
  type SearchTerm,
} from "./search-query";

interface Props {
  /** Deck paths available in the collection. */
  deckNames?: ReadonlyMap<number, string>;
  /** Whether to show the change history. */
  changes?: boolean;
  /** Search expression used to select matching records. */
  query: string;
  /** Parsed sections of the search expression. */
  parts: SearchPart[];
  /** Logical operator following the final search token. */
  trailing?: Conjunction;
  /** Content rendered inside this component. */
  children: ReactNode;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Opens the selected item for editing. */
  edit: (start: number, end: number, anchor?: HTMLButtonElement) => void;
  /** Current selection in the search chips. */
  selected?: number;
  /** Removes the current item. */
  remove: (term: SearchTerm, index: number) => void;
  /** Starts replacement of the selected media file. */
  replace: (start: number, end: number, value: string) => void;
}

export function SearchChips({
  deckNames,
  changes,
  query,
  parts,
  trailing,
  disabled,
  edit,
  selected,
  remove,
  replace,
  children,
}: Props) {
  function conjunction(join: Conjunction) {
    const title = join.label === "AND" ? "Change AND to OR" : "Change OR to AND";
    return (
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="search-join h-5 px-1 text-[10px] font-semibold tracking-wide text-muted-foreground"
        aria-label={title}
        title={title}
        disabled={disabled}
        onClick={() =>
          replace(
            join.start,
            join.end,
            join.start === join.end ? "OR " : join.label === "AND" ? "OR" : "AND",
          )
        }
      >
        {join.label}
      </Button>
    );
  }
  function operand({ term, index }: SearchPart) {
    const { start, end, key } = term;
    const text = query.slice(start, end);
    if (!key)
      return (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="min-w-0 shrink px-0 text-control font-normal text-ink"
          aria-label={"Edit " + text}
          disabled={disabled}
          onClick={() => edit(start, end)}
        >
          <span className="truncate">{text}</span>
        </Button>
      );
    const chip = chipLabel(query, term, changes);
    const { operator, negative, from, to } = chip;
    // Display a readable path while preserving the exact ID and edit offsets in the query.
    const deck = key === "did" ? deckNames?.get(Number(chip.value)) : undefined;
    const fieldKey = deck ? "deck" : key;
    const field = deck ? filters.deck : chip.field;
    const value = deck ?? chip.value;
    const description =
      (Object.hasOwn(filters, fieldKey) ? filters[fieldKey] : field) +
      (negative ? " Not " : " ") +
      value;
    const negate = (negative ? "Include " : "Exclude ") + field + " " + value;
    return (
      <span className="search-chip" data-search-tone={tokenTone(key)}>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="min-w-0 shrink gap-1.5 rounded-r-none px-1.5 text-caption font-normal text-subtle"
          aria-label={"Edit filter " + field}
          title={"Edit filter " + field}
          disabled={disabled}
          aria-expanded={selected === start}
          onClick={(event) => edit(start, end, event.currentTarget)}
        >
          <FilterIcon field={fieldKey} />
          <span className="truncate" data-field={fieldKey}>
            {field}
          </span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="rounded-none px-1.5 text-caption font-normal text-muted-foreground"
          aria-label={negate}
          title={negate}
          disabled={disabled}
          onClick={() => replace(start, start + Number(negative), negative ? "" : "-")}
        >
          {negative ? (operator === "is" ? "is not" : "not " + operator) : operator}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="min-w-0 shrink rounded-none px-1.5 text-caption text-ink"
          aria-label={"Edit " + description}
          title={deck ? deck + " · " + text : text}
          disabled={disabled}
          aria-expanded={selected === from}
          onClick={(event) => edit(from, to, event.currentTarget)}
        >
          <span className="truncate">{value || '""'}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="w-5 rounded-l-none text-muted-foreground hover:text-ink"
          aria-label={"Remove " + description}
          title={"Remove " + description}
          disabled={disabled}
          onClick={() => remove(term, index)}
        >
          <X aria-hidden="true" />
        </Button>
      </span>
    );
  }
  return (
    <>
      {parts.map((part) => (
        <span key={part.term.start} className="search-operand">
          {part.join && conjunction(part.join)}
          {part.open && <span className="search-group">{part.open}</span>}
          {operand(part)}
          {part.close && <span className="search-group">{part.close}</span>}
        </span>
      ))}
      <div className="flex min-w-0 max-w-full flex-auto items-center gap-1">
        {trailing && conjunction(trailing)}
        {children}
      </div>
    </>
  );
}
