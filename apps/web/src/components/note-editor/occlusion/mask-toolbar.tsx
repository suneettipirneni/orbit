import { maskAssignment } from "./masks";
import {
  Pentagon,
  Type,
  Circle,
  MousePointer2,
  RectangleHorizontal,
  Redo2,
  Trash2,
  Undo2,
} from "lucide-react";
import { Button } from "@orbit/ui/button";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import type { Mask, Shape } from "./masks";
interface MaskToolbarProps {
  /** Current editing tool. */
  tool: Shape | "select";
  /** Reports the chosen item to the owner. */
  choose: (tool: Shape | "select") => void;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Current selection in the mask toolbar. */
  selected?: Mask;
  /** Whether this change can still be reversed. */
  canUndo: boolean;
  /** Whether a reversed change can be reapplied. */
  canRedo: boolean;
  /** Undoes or redoes a mask edit. */
  history: (direction: "undo" | "redo") => void;
  /** Starts adding an item. */
  add: () => void;
  /** Removes the current item. */
  remove: () => void;
}

export function MaskToolbar({
  tool,
  choose,
  disabled,
  selected,
  canUndo,
  canRedo,
  history,
  add,
  remove,
}: MaskToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ViewSwitch
        label="Mask tool"
        value={tool}
        onChange={choose}
        options={[
          { value: "select", label: <MousePointer2 />, name: "Select and move" },
          { value: "rect", label: <RectangleHorizontal />, name: "Draw rectangle" },
          { value: "ellipse", label: <Circle />, name: "Draw ellipse" },
          { value: "polygon", label: <Pentagon />, name: "Draw polygon" },
          { value: "text", label: <Type />, name: "Add text label" },
        ]}
      />
      <ButtonGroup aria-label="Mask history">
        <Button
          size="icon-sm"
          variant="ghost"
          type="button"
          aria-label="Undo mask change"
          disabled={disabled || !canUndo}
          onClick={() => history("undo")}
        >
          <Undo2 />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          type="button"
          aria-label="Redo mask change"
          disabled={disabled || !canRedo}
          onClick={() => history("redo")}
        >
          <Redo2 />
        </Button>
      </ButtonGroup>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label="Delete selected mask"
        disabled={disabled || !selected}
        onClick={remove}
      >
        <Trash2 />
      </Button>
      {selected && (
        <span role="status" className="text-caption text-muted-foreground">
          {selected.shape === "rect"
            ? "Rectangle"
            : selected.shape === "ellipse"
              ? "Ellipse"
              : selected.shape === "polygon"
                ? "Polygon"
                : "Text"}{" "}
          · {maskAssignment(selected)}
        </span>
      )}
      <Button
        type="button"
        className="ml-auto"
        size="sm"
        variant="secondary"
        disabled={disabled}
        onClick={add}
      >
        {tool === "text" ? "Insert centered label" : "Insert centered mask"}
      </Button>
    </div>
  );
}
