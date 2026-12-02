import { CollapsibleTrigger } from "@orbit/ui/components/ui/collapsible";
import { Toggle } from "@orbit/ui/components/ui/toggle";
import { Button } from "@orbit/ui/button";
import { ChevronDown, ChevronRight, Code2, Maximize2, Minimize2, Pin } from "lucide-react";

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
}: {
  fieldId: string;
  name: string;
  source: boolean;
  expanded: boolean;
  collapsed: boolean;
  disabled: boolean;
  sticky: boolean;
  pin?: () => Promise<void>;
  pinDisabled: boolean;
  toggleSource: () => void;
  toggleExpanded: () => void;
}) {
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
        <span id={fieldId + "-label"} className="truncate font-medium">
          {name}
        </span>
        {pin && (
          <Toggle
            size="sm"
            type="button"
            className="field-pin"
            aria-label={"Keep " + name + " for next note"}
            title={"Keep " + name + " for next note"}
            pressed={sticky}
            disabled={pinDisabled}
            onPressedChange={() => void pin()}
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
