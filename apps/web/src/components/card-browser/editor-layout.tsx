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

export function EditorLayoutSelect({
  value,
  change,
}: {
  value: EditorLayout;
  change: (value: EditorLayout) => void;
}) {
  return (
    <Select
      items={layouts}
      value={value}
      onValueChange={(value) => {
        if (value) change(value);
      }}
    >
      <SelectTrigger size="sm" aria-label="Browser editor layout">
        <SelectValue />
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
