import { useAsyncRead } from "@orbit/react-hooks";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { useId, useState } from "react";
import { FolderPlus } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { SelectField } from "@orbit/ui/components/select-field";
import { Field, FieldError, FieldLabel } from "@orbit/ui/components/ui/field";
import { request } from "../../lib/api";
import { NewDeck } from "../deck-library/new-deck";

const loadDecks = (_: unknown, signal?: AbortSignal) => request("regularDeckNames", {}, signal);

interface TemplateDeckFieldProps {
  /** Current value presented by the control. */
  value: string | null;
  /** Reports the edited value to the owner. */
  change: (id: string | null) => void;
}

export function TemplateDeckField({ value, change }: TemplateDeckFieldProps) {
  const id = useId();
  const [creating, setCreating] = useState(false);
  const [revision, refresh] = useState(0);
  const { source, error } = useAsyncRead(loadDecks, null, revision);
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id}>Deck for new cards</FieldLabel>
      <div className="flex min-w-0 gap-1">
        <Read
          source={source}
          fallback={<Skeleton role="status" aria-label="Loading deck" className="h-8 flex-1" />}
          failure={() => null}
        >
          {(decks) => {
            const choices = [
              { label: "Deck chosen when adding", value: "inherit" },
              ...decks.map((d) => ({ label: d.name, value: d.id })),
            ];
            if (value && !choices.some((d) => d.value === value))
              choices.push({ label: "Unavailable deck", value });
            return (
              <SelectField
                id={id}
                className="min-w-0 flex-1"

                items={choices}
                value={value ?? "inherit"}
                onValueChange={(v) => change(v === "inherit" ? null : v)}
              />
            );
          }}
        </Read>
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
