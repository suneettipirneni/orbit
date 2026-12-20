import { ResultMessage } from "@orbit/ui/components/result-message";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { Button } from "@orbit/ui/button";
import { useState } from "react";
import { Bookmark, Pencil, Search } from "lucide-react";
import type { SavedSearch } from "@orbit/contracts";

interface SavedSearchListProps {
  /** Saved searches available in the current profile. */
  saved: SavedSearch[];
  /** Starts work through the shared action controller. */
  run: (query: string) => void;
  /** Opens the selected item for editing. */
  edit: (item: SavedSearch) => void;
}

export function SavedSearchList({ saved, run, edit }: SavedSearchListProps) {
  const [filter, setFilter] = useState("");
  const term = filter.trim().toLocaleLowerCase();
  const entries = saved.filter((item) =>
    (item.name + " " + item.query).toLocaleLowerCase().includes(term),
  );
  if (!saved.length) return <ResultMessage>No saved searches in this collection.</ResultMessage>;
  return (
    <>
      <InputGroup className="search saved-filter">
        <InputGroupInput
          type="search"
          aria-label="Find a saved search"
          placeholder="Find a saved search…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
      </InputGroup>
      <ul className="saved-list">
        {entries.map((item) => (
          <li key={item.name}>
            <Button
              variant="ghost"
              className="run-saved"
              aria-label={"Run " + item.name}
              onClick={() => run(item.query)}
            >
              <Bookmark />
              <span>
                <strong>{item.name}</strong>
                <code>{item.query || "All cards"}</code>
              </span>
            </Button>
            <Button
              variant="ghost"
              className="edit-saved"
              aria-label={"Edit " + item.name}
              title={"Edit " + item.name}
              onClick={() => edit(item)}
            >
              <Pencil />
            </Button>
          </li>
        ))}
      </ul>
      {!entries.length && (
        <ResultMessage
          action={
            <Button variant="secondary" onClick={() => setFilter("")}>
              Clear search
            </Button>
          }
        >
          No saved searches match this filter.
        </ResultMessage>
      )}
    </>
  );
}
