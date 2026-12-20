import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import type { Row } from "./field-draft";
interface FieldListProps {
  /** Rows in display order. */
  rows: Row[];
  /** Current selection in the field list. */
  selected: number;
  /** Ordering applied to the result set. */
  sort: number;
  /** Reports the chosen item to the owner. */
  select: (key: number) => void;
  /** Starts adding an item. */
  add: () => void;
  /** Removes the current item. */
  remove: () => void;
  /** Moves the selection to its new location. */
  move: (from: number, to: number) => void;
}

export function FieldList({ rows, selected, sort, select, add, remove, move }: FieldListProps) {
  const index = rows.findIndex((r) => r.key === selected);
  return (
    <section className="field-list">
      <header>
        <h3>Fields</h3>
        <div className="actions">
          <Button type="button" variant="outline" onClick={add}>
            <Plus />
            Add field
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={rows.length < 2 || rows[index].required}
            onClick={remove}
          >
            <Trash2 />
            Remove
          </Button>
        </div>
      </header>
      <ToggleGroup
        className="schema-rows w-full items-stretch"
        orientation="vertical"
        size="sm"
        spacing={1}
        value={[String(selected)]}
        onValueChange={(v) => {
          if (v.length) select(Number(v[0]));
        }}
        aria-label="Field order"
      >
        {rows.map((r, i) => (
          <ToggleGroupItem
            className="justify-start"
            value={String(r.key)}
            key={r.key}
            aria-label={"Select " + r.name}
            draggable
            onDragStart={(e) => e.dataTransfer.setData("application/x-orbit-field", String(r.key))}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("application/x-orbit-field")) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const data = e.dataTransfer.getData("application/x-orbit-field");
              if (data)
                move(
                  rows.findIndex((row) => row.key === Number(data)),
                  i,
                );
            }}
          >
            <GripVertical />
            <strong className="text-left">{r.name || "Untitled field"}</strong>
            {r.key === sort && <small>Sort field</small>}
            <span>{r.size} px</span>
            <span>{r.font}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="field-order">
        <span>
          Position {index + 1} of {rows.length}
        </span>
        <Button
          variant="ghost"
          type="button"
          size="icon-sm"
          aria-label="Move field up"
          disabled={index === 0}
          onClick={() => move(index, index - 1)}
        >
          <ArrowUp />
        </Button>
        <Button
          variant="ghost"
          type="button"
          size="icon-sm"
          aria-label="Move field down"
          disabled={index === rows.length - 1}
          onClick={() => move(index, index + 1)}
        >
          <ArrowDown />
        </Button>
      </div>
    </section>
  );
}
