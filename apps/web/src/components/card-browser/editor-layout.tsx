import { AppWindow, PanelsTopLeft, PanelRight, PanelBottom } from "lucide-react";
import { useState } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@orbit/ui/components/ui/select";

const layouts = [
  { value: "dialog", label: "Editor: dialog" },
  { value: "auto", label: "Editor: automatic" },
  { value: "right", label: "Editor: right" },
  { value: "bottom", label: "Editor: bottom" },
] as const;
export type EditorLayout = (typeof layouts)[number]["value"];
const icons = { dialog: AppWindow, auto: PanelsTopLeft, right: PanelRight, bottom: PanelBottom };
const key = "orbit.browser.editor-layout";

export function useEditorLayout() {
  const [layout, setLayout] = useState<EditorLayout>(() => {
    const value = localStorage.getItem(key);
    return layouts.find((layout) => layout.value === value)?.value ?? "dialog";
  });
  return {
    layout,
    change(value: EditorLayout) {
      localStorage.setItem(key, value);
      setLayout(value);
    },
  };
}

interface EditorLayoutSelectProps {
  /** Current value presented by the control. */
  value: EditorLayout;
  /** Reports the edited value to the owner. */
  change: (value: EditorLayout) => void;
}

export function EditorLayoutSelect({ value, change }: EditorLayoutSelectProps) {
  const Icon = icons[value];
  return (
    <Select
      items={layouts}
      value={value}
      onValueChange={(value) => {
        if (value) change(value);
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label="Browser editor layout"
        title={"Editor layout · " + value}
        className="gap-1 border-transparent bg-transparent px-2 text-muted-foreground shadow-none hover:bg-muted hover:text-ink enabled:hover:not-focus-visible:border-transparent"
      >
        <Icon aria-hidden="true" className="size-4" />
        <SelectValue className="sr-only" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {layouts.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
