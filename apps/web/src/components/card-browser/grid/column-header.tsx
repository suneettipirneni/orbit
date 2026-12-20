import { TableHead } from "@orbit/ui/components/ui/table";
import { useRef, useState, type ComponentProps, type DragEvent } from "react";
import { ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@orbit/ui/components/ui/context-menu";
import type { ColumnLayout } from "./use-column-layout";
import { ColumnResizer } from "./column-resizer";

const transferType = "application/x-orbit-browser-column";

interface Props<Key extends string> extends ComponentProps<"th"> {
  /** Column used to locate or order the value. */
  column: Key;
  /** Human-readable text identifying this control. */
  label: string;
  /** Horizontal extent available for layout. */
  width: number;
  /** Arrangement of fields and templates. */
  layout: ColumnLayout<Key>;
  /** Keys identifying the relevant entries. */
  keys: Key[];
}
interface ColumnHeaderProps<Key extends string> extends Props<Key> {}

export function ColumnHeader<Key extends string>({
  column,
  label,
  width,
  layout,
  keys,
  children,
  ...props
}: ColumnHeaderProps<Key>) {
  const [edge, setEdge] = useState<"before" | "after">();
  const header = useRef<HTMLTableCellElement>(null);
  const movable = column !== layout.pinned;
  const adjacent = (step: number) => keys[keys.indexOf(column) + step];
  function before(event: DragEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientX < box.left + box.width / 2;
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<TableHead {...props} ref={header} scope="col" />}
        data-column={column}
        draggable={movable}
        data-drop-edge={edge}
        title={movable ? "Drag to reorder · right-click for column options" : "Pinned column"}
        onDragStart={(e) => {
          if (!movable || (e.target instanceof Element && e.target.closest(".column-resizer"))) {
            e.preventDefault();
            return;
          }
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData(transferType, column);
        }}
        onDragOver={(e) => {
          if (!movable || !e.dataTransfer.types.includes(transferType)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setEdge(before(e) ? "before" : "after");
        }}
        onDragLeave={(e) => {
          if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
            setEdge(undefined);
        }}
        onDragEnd={() => setEdge(undefined)}
        onDrop={(e) => {
          setEdge(undefined);
          if (!e.dataTransfer.types.includes(transferType)) return;
          e.preventDefault();
          const key = keys.find((k) => k === e.dataTransfer.getData(transferType));
          if (key) layout.move(key, column, before(e));
        }}
        onKeyDown={(e) => {
          if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
          e.preventDefault();
          const box = e.currentTarget.getBoundingClientRect();
          e.currentTarget.dispatchEvent(
            new MouseEvent("contextmenu", {
              bubbles: true,
              cancelable: true,
              button: 2,
              clientX: box.left + 8,
              clientY: box.bottom,
            }),
          );
        }}
      >
        {children}
        <ColumnResizer column={column} label={label} width={width} layout={layout} />
      </ContextMenuTrigger>
      <ContextMenuContent
        aria-label={label + " column options"}
        finalFocus={() => header.current?.querySelector<HTMLElement>(".column-resizer") ?? false}
      >
        <ContextMenuItem
          disabled={!movable || !adjacent(-1) || adjacent(-1) === layout.pinned}
          onClick={() => layout.move(column, adjacent(-1), true)}
        >
          <ArrowLeft /> Move left
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!movable || !adjacent(1)}
          onClick={() => layout.move(column, adjacent(1), false)}
        >
          <ArrowRight /> Move right
        </ContextMenuItem>
        <ContextMenuItem
          disabled={layout.widths[column] === undefined}
          onClick={() => layout.resize(column)}
        >
          <RotateCcw /> Reset width
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
