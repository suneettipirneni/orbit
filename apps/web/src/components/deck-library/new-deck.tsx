import { useButtonAction } from "@orbit/react-hooks";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogHeader,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { FieldError, Field, FieldLabel, FieldDescription } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";

import { useState } from "react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";

export function NewDeck({
  close,
  created,
  filtered,
}: {
  filtered?: () => void;
  close: () => void;
  created: (id: number) => void;
}) {
  const [name, setName] = useState("");
  const { pending, run: execute } = useButtonAction();
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <DialogContent aria-labelledby="deck-title">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();

            return execute(async (signal) => {
              try {
                const deck = await request("createDeck", { name }, signal);
                created(deck.id);
              } catch (reason) {
                setError(String(reason instanceof Error ? reason.message : reason));
              }
            });
          }}
        >
          <DialogHeader>
            <DialogTitle id="deck-title">New deck</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="new-deck-name">Deck name</FieldLabel>
            <Input
              id="new-deck-name"
              aria-describedby="new-deck-hint"
              autoFocus
              required
              maxLength={256}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <FieldDescription id="new-deck-hint">Use :: to create a subdeck.</FieldDescription>
            {filtered && (
              <div className="flex">
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  type="button"
                  disabled={pending}
                  onClick={filtered}
                >
                  Create a filtered deck…
                </Button>
              </div>
            )}
          </Field>
          {error && <FieldError>{error}</FieldError>}
          <DialogFooter>
            <Button variant="outline" type="button" disabled={pending} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !name.trim()}>
              Create deck
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
