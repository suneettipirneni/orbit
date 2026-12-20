import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@orbit/ui/components/ui/field";
import { Separator } from "@orbit/ui/components/ui/separator";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverDescription,
} from "@orbit/ui/components/ui/popover";
import { maskAssignment, type Mask } from "./masks";

interface MaskAssignmentProps {
  /** Occlusion shape currently being edited. */
  mask: Mask;
  /** Card identifiers in the selected scope. */
  cards: number[];
  /** Next unused card number available for this mask. */
  next: number;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reports the edited value to the owner. */
  change: (cards: number[]) => void;
}

export function MaskAssignment({ mask, cards, next, disabled, change }: MaskAssignmentProps) {
  const [open, setOpen] = useState(false);
  function assign(cards: number[]) {
    change(cards);
    setOpen(false);
  }
  const selected = mask.ordinals.filter((n) => n > 0);
  return (
    <Field orientation="horizontal" className="w-fit">
      <FieldLabel htmlFor="mask-assignment">Selected mask</FieldLabel>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          id="mask-assignment"
          disabled={disabled}
          render={<Button type="button" variant="secondary" size="sm" />}
        >
          {maskAssignment(mask)}
          <ChevronDown data-icon="inline-end" />
        </PopoverTrigger>
        <PopoverContent align="start">
          <PopoverHeader>
            <PopoverTitle>Assign mask to cards</PopoverTitle>
            <PopoverDescription>
              Selected cards share this mask. Changes apply when you save the note.
            </PopoverDescription>
          </PopoverHeader>
          <FieldGroup className="max-h-48 shrink-0 gap-2 overflow-y-auto py-1">
            {cards.map((card) => (
              <Field key={card} orientation="horizontal">
                <Checkbox
                  id={`mask-card-${card}`}
                  checked={selected.includes(card)}
                  disabled={disabled || (selected.length === 1 && selected[0] === card)}
                  onCheckedChange={(checked) =>
                    change(checked ? [...selected, card] : selected.filter((n) => n !== card))
                  }
                />
                <FieldLabel htmlFor={`mask-card-${card}`}>Card {card}</FieldLabel>
              </Field>
            ))}
          </FieldGroup>
          <Separator />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled || next > 65535}
            onClick={() => assign([next])}
          >
            Move to new card
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled || mask.ordinals.every((n) => n === 0)}
            onClick={() => assign([0])}
          >
            Make always-visible annotation
          </Button>
        </PopoverContent>
      </Popover>
    </Field>
  );
}
