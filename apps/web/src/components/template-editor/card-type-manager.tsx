import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogHeader,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { Field, FieldLabel, FieldError } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { useReducer } from "react";
import { ArrowDown, ArrowUp, CopyPlus, Trash2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { TemplateDeckField } from "./template-deck-field";
import { editOrder, nameError, type TypeOrder } from "./card-type-order";

interface CardTypeManagerProps {
  /** Starting value before any local edits. */
  initial: TypeOrder;
  /** Totals grouped by category. */
  counts: number[];
  /** Dismisses the current surface. */
  close: () => void;
  /** Commits the current choices. */
  apply: (draft: TypeOrder) => void;
}

export function CardTypeManager({ initial, counts, close, apply }: CardTypeManagerProps) {
  const [draft, edit] = useReducer(editOrder, initial);
  const { templates, index, order } = draft;
  const error = nameError(templates);
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (open) return;

        close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="type-order-dialog w-[min(460px,calc(100vw-20px))] max-w-none sm:max-w-none p-0 gap-0"
        aria-labelledby="order-heading"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle id="order-heading">Manage card types</DialogTitle>
          <span>
            {templates.length} {templates.length === 1 ? "type" : "types"}
          </span>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!error)
              apply({ ...draft, templates: templates.map((t) => ({ ...t, name: t.name.trim() })) });
          }}
        >
          <div className="order-body">
            <div className="order-actions">
              <Button type="button" variant="outline" onClick={() => edit({ type: "add" })}>
                <CopyPlus />
                Copy card type
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={templates.length === 1}
                onClick={() => edit({ type: "remove" })}
              >
                <Trash2 />
                Remove
              </Button>
              <ButtonGroup className="order-moves" aria-label="Reorder selected card type">
                <Button
                  variant="outline"
                  type="button"
                  size="icon-sm"
                  aria-label="Move card type up"
                  disabled={!index}
                  onClick={() => edit({ type: "move", step: -1 })}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  size="icon-sm"
                  aria-label="Move card type down"
                  disabled={index === templates.length - 1}
                  onClick={() => edit({ type: "move", step: 1 })}
                >
                  <ArrowDown />
                </Button>
              </ButtonGroup>
            </div>
            <div className="order-list">
              <div className="order-columns">
                <span>Position</span>
                <span>Card type</span>
                <span>Cards</span>
              </div>
              <ToggleGroup
                aria-label="Card type order"
                className="w-full items-stretch"
                size="sm"
                orientation="vertical"
                spacing={1}
                value={[String(index)]}
                onValueChange={(v) => {
                  if (v.length) edit({ type: "select", index: Number(v[0]) });
                }}
              >
                {templates.map((t, i) => (
                  <ToggleGroupItem
                    className="w-full px-0"
                    value={String(i)}
                    key={i}
                    aria-label={"Select " + (t.name || "unnamed card type")}
                  >
                    <span className="order-row">
                      <small>{i + 1}</small>
                      <strong>{t.name || "Unnamed"}</strong>
                      <small>
                        {order[i] === null ? "New" : counts[order[i]!].toLocaleString()}
                      </small>
                    </span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            <Field className="order-edit">
              <FieldLabel htmlFor="template-name">Card type name</FieldLabel>
              <Input
                id="template-name"
                value={templates[index].name}
                onChange={(e) => edit({ type: "rename", name: e.target.value })}
              />
            </Field>
            <TemplateDeckField
              value={templates[index].targetDeckId ?? null}
              change={(id) => edit({ type: "deck", id })}
            />
            {error && <FieldError>{error}</FieldError>}
          </div>
          <DialogFooter className="m-0">
            <Button variant="outline" type="button" onClick={close}>
              Cancel
            </Button>
            <Button disabled={!!error} type="submit">
              Apply to draft
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
