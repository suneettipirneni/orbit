import { Braces } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";

interface Props {
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Next unused cloze number. */
  next: number;
  /** Formats the supplied value for display. */
  format: (command: "cloze" | "repeatCloze") => void;
}

export function ClozeTools({ disabled, next, format }: Props) {
  const mac = navigator.platform.startsWith("Mac");
  return (
    <ButtonGroup className="tool-group" aria-label="Cloze deletions">
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        disabled={disabled}
        aria-label="Insert cloze"
        aria-keyshortcuts={mac ? "Meta+Shift+C" : "Control+Shift+C"}
        title={`Insert cloze ${next} (${mac ? "⌘⇧C" : "Ctrl+Shift+C"})`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => format(event.altKey ? "repeatCloze" : "cloze")}
      >
        <Braces />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        type="button"
        className="reuse-cloze"
        disabled={disabled || next === 1}
        aria-keyshortcuts={mac ? "Meta+Alt+Shift+C" : "Control+Alt+Shift+C"}
        title={
          next === 1
            ? "Insert a cloze first"
            : `Reuse cloze ${next - 1} (${mac ? "⌘⌥⇧C" : "Ctrl+Alt+Shift+C"})`
        }
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => format("repeatCloze")}
      >
        Same card
      </Button>
    </ButtonGroup>
  );
}
