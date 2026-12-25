import { CollapsibleTrigger } from "@orbit/ui/components/ui/collapsible";
import { Toggle } from "@orbit/ui/components/ui/toggle";
import { Button } from "@orbit/ui/button";
import { ChevronDown, ChevronRight, Code2, Maximize2, Minimize2, Pin } from "lucide-react";

interface FieldHeadingProps {
  /** Identifier of the field. */
  fieldId: string;
  /** Name identifying this field heading. */
  name: string;
  /** Original field heading input before local changes. */
  source: boolean;
  /** Whether the nested content is visible. */
  expanded: boolean;
  /** Whether the contents are folded away. */
  collapsed: boolean;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Keep the field value when adding the next note. */
  sticky: boolean;
  /** Toggles whether the item stays pinned. */
  pin?: () => Promise<void>;
  /** Whether the pin control is unavailable. */
  pinDisabled: boolean;
  /** Toggles the source setting. */
  toggleSource: () => void;
  /** Toggles the expanded setting. */
  toggleExpanded: () => void;
}

export function FieldHeading({
  fieldId,
  name,
  source,
  expanded,
  collapsed,
  disabled,
  sticky,
  pin,
  pinDisabled,
  toggleSource,
  toggleExpanded,
}: FieldHeadingProps) {
  return (
    <div className="note-field-label">
      <div className="field-name-tools">
        <CollapsibleTrigger
          aria-label={name}
          title={(collapsed && !expanded ? "Expand " : "Collapse ") + name}
          render={
            <Button variant="ghost" size="icon-sm" type="button" className="field-disclosure" />
          }
        >
          {collapsed && !expanded ? <ChevronRight /> : <ChevronDown />}
        </CollapsibleTrigger>
        <span id={fieldId + "-label"} className="truncate font-semibold">
          {name}
        </span>
        {pin && (
          <Toggle
            size="sm"
            type="button"
            className="field-pin text-muted-foreground aria-pressed:bg-selected aria-pressed:text-accent-foreground"
            aria-label={"Keep " + name + " for next note"}
            title={"Keep " + name + " for next note"}
            pressed={sticky}
            disabled={pinDisabled}
            changeAction={pin}
          >
            <Pin />
          </Toggle>
        )}
      </div>
      <div className="field-tools">
        <Toggle
          size="sm"
          type="button"
          aria-label={"HTML source for " + name}
          pressed={source}
          title="HTML source"
          disabled={disabled}
          onPressedChange={toggleSource}
        >
          <Code2 />
          <span className={source ? undefined : "source-mode-label"}>
            {source ? "HTML source" : "HTML"}
          </span>
        </Toggle>
        <Button
          variant="ghost"
          type="button"
          size="icon-sm"
          title={expanded ? "Restore fields" : "Expand field"}
          aria-label={(expanded ? "Restore " : "Expand ") + name}
          aria-expanded={expanded}
          aria-controls={fieldId}
          onClick={toggleExpanded}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
      </div>
    </div>
  );
}
