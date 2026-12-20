import { useTimeout, useButtonAction } from "@orbit/react-hooks";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogHeader,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { FieldError, Field, FieldLabel, FieldDescription } from "@orbit/ui/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { DeckCover } from "@orbit/ui/components/deck-cover";
import type { DeckArt } from "@orbit/contracts";

import { useState } from "react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { CoverPicker } from "./deck-customizer";
import { useDeckArt, notifyCoverChange } from "./deck-mark";

interface NewDeckProps {
  /** Opens the filtered deck builder. */
  filtered?: () => void;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after creation succeeds. */
  created: (id: number) => void;
}

export function NewDeck({ close, created, filtered }: NewDeckProps) {
  const [name, setName] = useState("");
  const { pending, run: execute } = useButtonAction();
  const [draft, setDraft] = useState<DeckArt>();
  const path = name.trim();
  // The automatic palette hashes the root name. Let typing settle before recoloring the preview.
  const [previewPath, setPreviewPath] = useState(path);
  useTimeout(path, 250, setPreviewPath);
  const { inherited } = useDeckArt(path.includes("::") ? path : previewPath);
  const art = draft ?? inherited;
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <DialogContent
        aria-labelledby="deck-title"
        className="cover-editor max-h-[calc(100dvh-1rem)] gap-0 overflow-y-auto rounded-2xl p-0 sm:max-w-[432px]"
      >
        <form
          className="new-deck grid min-w-0 grid-cols-1"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();

            return execute(async (signal) => {
              try {
                const deck = await request("createDeck", { name, art: draft }, signal);
                created(deck.id);
                if (draft) notifyCoverChange();
              } catch (reason) {
                setError(String(reason instanceof Error ? reason.message : reason));
              }
            });
          }}
        >
          <DialogHeader className="px-4 pt-4 pb-3 [@media(max-height:550px)]:py-2">
            <DialogTitle id="deck-title">New deck</DialogTitle>
          </DialogHeader>
          <Field className="gap-1.5 px-4">
            <FieldLabel className="[@media(max-height:550px)]:sr-only" htmlFor="new-deck-name">
              Deck name
            </FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <DeckCover {...art} mini />
              </InputGroupAddon>
              <InputGroupInput
                id="new-deck-name"
                placeholder="Deck name"
                aria-describedby="new-deck-hint"
                autoFocus
                required
                disabled={pending}
                maxLength={256}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError("");
                }}
              />
            </InputGroup>
            <FieldDescription id="new-deck-hint">Use :: to create a subdeck.</FieldDescription>
            {error && <FieldError role="alert">{error}</FieldError>}
          </Field>
          <CoverPicker
            path={path}
            art={art}
            canReset={!!draft}
            onChange={setDraft}
            busy={pending}
          />
          <DialogFooter className="sticky bottom-0 z-20 m-0 flex-row items-center justify-end bg-popover p-3 [@media(max-height:550px)]:py-2">
            {filtered && (
              <Button
                variant="link"
                size="sm"
                className="mr-auto px-0 text-caption"
                aria-label="Create a filtered deck…"
                type="button"
                disabled={pending}
                onClick={filtered}
              >
                Filtered deck…
              </Button>
            )}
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
