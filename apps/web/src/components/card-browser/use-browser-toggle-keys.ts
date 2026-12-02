import { useEffect } from "react";
import { browserActionShortcuts } from "@orbit/contracts";

/** Keep browser commands available to renderer keyboard input as well as the OS menu. */
export function useBrowserToggleKeys() {
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.repeat) return;
      if (document.querySelector('[role="dialog"][data-open], [role="alertdialog"][data-open]'))
        return;
      const key =
        event.altKey && /^Key[A-Z]$/.test(event.code)
          ? event.code.slice(3).toLowerCase()
          : event.key.toLowerCase();
      const binding = browserActionShortcuts.find(
        (binding) =>
          binding.key === key && binding.alt === event.altKey && binding.shift === event.shiftKey,
      );
      const id =
        binding?.command ??
        (event.altKey
          ? undefined
          : key === "j"
            ? event.shiftKey
              ? "browser-toggle-bury"
              : "browser-toggle-suspend"
            : !event.shiftKey && /^[1-7]$/.test(key)
              ? "browser-toggle-flag-" + key
              : !event.shiftKey && key === "k"
                ? "toggle-note-mark"
                : undefined);
      if (!id) return;
      const target = [
        ...document.querySelectorAll<HTMLButtonElement>(
          ".browser-workspace button[data-workspace-command]:enabled",
        ),
      ].find((button) => (button.dataset.workspaceCommand || button.id) === id);
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      target.click();
    }
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  }, []);
}
