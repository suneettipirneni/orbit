import { Button } from "@orbit/ui/button";
import { Badge } from "@orbit/ui/components/ui/badge";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { InputGroup, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { X } from "lucide-react";
import { itemColor } from "../../lib/item-color";

export function TagEditor({
  value,
  change,
  deactivate,
}: {
  value: string;
  change: (value: string) => void;
  deactivate: () => void;
}) {
  const tokens = value.split(/\s+/);
  const pending = tokens.pop() || "";
  const tags = tokens.filter(Boolean);
  function update(next: string[], entry = "") {
    change([...new Set(next), entry].join(" "));
  }
  return (
    <Field
      orientation="horizontal"
      className="min-w-0 max-w-full gap-2 px-3.5 py-1.5 min-[1100px]:flex-col min-[1100px]:items-stretch min-[1100px]:p-0"
    >
      <FieldLabel
        htmlFor="note-tags-input"
        className="flex-none! min-[1100px]:w-full min-[1100px]:text-xs min-[1100px]:text-muted-foreground"
      >
        Tags
      </FieldLabel>
      <InputGroup className="h-auto min-h-8 min-w-0 max-w-full flex-wrap gap-1 px-1.5 py-0.5">
        {tags.map((tag, i) => (
          <Badge
            variant="secondary"
            className="tag-chip max-w-full gap-0.5"
            data-tone={itemColor(tag)}
            key={i}
          >
            <span className="truncate" title={tag}>
              {tag}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              className="size-4"
              aria-label={"Remove tag " + tag}
              type="button"
              onClick={() =>
                update(
                  tags.filter((_, index) => index !== i),
                  pending,
                )
              }
            >
              <X />
            </Button>
          </Badge>
        ))}
        <InputGroupInput
          className="h-6 min-w-20 px-1"
          id="note-tags-input"
          value={pending}
          onFocus={deactivate}
          onChange={(e) => update(tags, e.target.value)}
          onBlur={() => {
            if (pending) update([...tags, pending]);
          }}
          placeholder="Add tag…"
          onKeyDown={(e) => {
            if (
              [" ", "Enter", ","].includes(e.key) &&
              !e.metaKey &&
              !e.ctrlKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              update([...tags, pending].filter(Boolean));
            } else if (e.key === "Backspace" && !pending) update(tags.slice(0, -1));
          }}
        />
      </InputGroup>
    </Field>
  );
}
