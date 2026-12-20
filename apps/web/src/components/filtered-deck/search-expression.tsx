import { useButtonAction } from "@orbit/react-hooks";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@orbit/ui/components/ui/input-group";
import { SelectField } from "@orbit/ui/components/select-field";
import { useState } from "react";
import { BookmarkPlus, Search } from "lucide-react";
import type { SavedSearch } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";

interface SearchExpressionProps {
  /** Current value presented by the control. */
  value: string;
  /** Reports the edited value to the owner. */
  change: (value: string) => void;
  /** Saved searches available in the current scope. */
  searches: SavedSearch[];
  /** Notifies the owner after a successful save. */
  saved: () => void;
  /** Use the lower-emphasis visual style. */
  secondary: boolean;
  /** Request focus when the control mounts. */
  autoFocus?: boolean;
}

export function SearchExpression({
  value,
  change,
  searches,
  saved,
  secondary,
  autoFocus,
}: SearchExpressionProps) {
  const [naming, setNaming] = useState(false),
    [error, setError] = useState("");
  const { pending: busy, run: execute } = useButtonAction();
  const label = secondary ? "Second search expression" : "Search expression";
  return (
    <section className="filter-search">
      <div className="filter-section-heading">
        <h2>{label}</h2>
        <Button
          variant="ghost"
          type="button"
          aria-expanded={naming}
          aria-label={"Save " + label.toLowerCase()}
          onClick={() => {
            setNaming(!naming);
            setError("");
          }}
        >
          <BookmarkPlus />
          Save query
        </Button>
      </div>
      <div className="filter-query-inputs">
        <InputGroup>
          <InputGroupInput
            autoFocus={autoFocus}
            type="search"
            className=""
            aria-label={label}
            spellCheck={false}
            value={value}
            placeholder="All eligible cards"
            onChange={(e) => change(e.target.value)}
          />
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
        {searches.length > 0 && (
          <SelectField
            aria-label={"Load saved query for " + label.toLowerCase()}
            value=""
            onValueChange={(selectionValue) => change(searches[Number(selectionValue)].query)}
            items={[
              { label: "Load saved query…", value: "", disabled: true },
              ...(searches.map((s, i) => ({ label: s.name, value: i })) ?? []),
            ]}
          />
        )}
      </div>
      {naming && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name"));
            return execute(async (signal) => {
              try {
                await request(
                  "changeSavedSearch",
                  {
                    action: "save",
                    name,
                    query: value,
                    scope: "all",
                  },
                  signal,
                );
                saved();
                setNaming(false);
              } catch (e) {
                setError((e as Error).message);
              }
            });
          }}
        >
          <InputGroup>
            <InputGroupInput
              required
              autoFocus
              aria-label="Saved query name"
              placeholder="Query name"
              name="name"
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton type="submit" disabled={busy}>
                Save
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </form>
      )}
      {naming && error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </section>
  );
}
