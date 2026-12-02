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

export function SearchExpression({
  value,
  change,
  searches,
  saved,
  secondary,
  autoFocus,
}: {
  value: string;
  change: (value: string) => void;
  searches: SavedSearch[];
  saved: () => void;
  secondary: boolean;
  autoFocus?: boolean;
}) {
  const [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const label = secondary ? "Second search expression" : "Search expression";
  return (
    <section className="filter-search">
      <div className="filter-section-heading">
        <h2>{label}</h2>
        <Button
          variant="ghost"
          type="button"
          aria-expanded={saving}
          aria-label={"Save " + label.toLowerCase()}
          onClick={() => {
            setSaving(!saving);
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
      {saving && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name"));
            setBusy(true);
            try {
              await request("changeSavedSearch", {
                action: "save",
                name,
                query: value,
                scope: "all",
              });
              saved();
              setSaving(false);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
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
      {saving && error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </section>
  );
}
