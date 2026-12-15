import { browserActionShortcuts } from "@orbit/contracts";
import { ContextMenuShortcut } from "@orbit/ui/components/ui/context-menu";

type Command = (typeof browserActionShortcuts)[number]["command"] | "browser-go-note";

export function RowShortcut({ command }: { command: Command }) {
  const binding =
    command === "browser-go-note"
      ? { key: "e", shift: true, alt: false }
      : browserActionShortcuts.find((item) => item.command === command);
  if (!binding) return null;
  const mac = navigator.platform.includes("Mac");
  const key = binding.key === "delete" ? (mac ? "⌦" : "Del") : binding.key.toUpperCase();
  const label = mac
    ? (binding.alt ? "⌥" : "") + (binding.shift ? "⇧" : "") + "⌘" + key
    : "Ctrl+" + (binding.alt ? "Alt+" : "") + (binding.shift ? "Shift+" : "") + key;
  return (
    <ContextMenuShortcut aria-hidden="true" className="pl-3 tracking-normal">
      {label}
    </ContextMenuShortcut>
  );
}
