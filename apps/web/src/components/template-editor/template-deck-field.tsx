import { useId, useState } from "react";
import { FolderPlus } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { SelectField } from "@orbit/ui/components/select-field";
import { Field, FieldError, FieldLabel } from "@orbit/ui/components/ui/field";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { NewDeck } from "../deck-library/new-deck";

const loadDecks = () => request("regularDeckNames", {});

export function TemplateDeckField({
  value,
  change,
}: {
  value: string | null;
  change: (id: string | null) => void;
}) {
  const id = useId();
  const [creating, setCreating] = useState(false);
  const [revision, refresh] = useState(0);
  const { fields: decks, error } = useBrowserDetails(loadDecks, null, revision);
  const choices = [
    { label: "Deck chosen when adding", value: "inherit" },
    ...(decks ?? []).map((d) => ({ label: d.name, value: d.id })),
  ];
  if (value && !choices.some((d) => d.value === value))
    choices.push({ label: decks ? "Unavailable deck" : "Loading deck…", value });
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id}>Deck for new cards</FieldLabel>
      <div className="flex min-w-0 gap-1">
        <SelectField
          id={id}
          className="min-w-0 flex-1"
          disabled={!decks}
          items={choices}
          value={value ?? "inherit"}
          onValueChange={(v) => change(v === "inherit" ? null : v)}
        />
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Create destination deck"
          title="Create destination deck"
          onClick={() => setCreating(true)}
        >
          <FolderPlus />
        </Button>
      </div>
      {error && <FieldError role="alert">{error}</FieldError>}
      {creating && (
        <NewDeck
          close={() => setCreating(false)}
          created={(deckId) => {
            change(String(deckId));
            refresh((v) => v + 1);
            setCreating(false);
            window.dispatchEvent(new Event("orbit:refresh"));
          }}
        />
      )}
    </Field>
  );
}
