import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { useSidebar } from "@orbit/ui/components/ui/sidebar";

const treeCommand = "browser-go-sidebar";
export function useSidebarFocus(host: HTMLElement | null, disabled: boolean) {
  const { isMobile, setOpen, setOpenMobile } = useSidebar();
  const waiting = useRef<string | null>(null);
  function focus(selector: string) {
    const el = host?.querySelector<HTMLElement>(selector);
    if (!el) return false;
    el.focus();
    return true;
  }
  const run = useEffectEvent((id: string) => {
    if (disabled || id !== treeCommand) return false;
    const modal = Array.from(
      document.querySelectorAll('[role="dialog"][data-open],[role="alertdialog"][data-open]'),
    ).at(-1);
    if (modal && !(host && modal.contains(host))) return false;
    const selector = '[role="treeitem"][tabindex="0"]';
    if (focus(selector) || (host && focus('[role="treeitem"]:not(:disabled)'))) return true;
    waiting.current = selector;
    if (isMobile) setOpenMobile(true);
    else setOpen(true);
    return true;
  });
  useLayoutEffect(() => {
    if (!host || !waiting.current) return;
    // The sheet establishes its focus trap on mount, before the requested target receives focus.
    const frame = requestAnimationFrame(() => {
      if (waiting.current) {
        const el =
          host.querySelector<HTMLElement>(waiting.current) ??
          host.querySelector<HTMLElement>('[role="treeitem"]:not(:disabled)');
        el?.focus();
        waiting.current = null;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [host]);
  useEffect(() => {
    const command = (e: Event) => run((e as CustomEvent<string>).detail);
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        !(e.metaKey || e.ctrlKey) ||
        document.querySelector('[role="menu"],[role="listbox"]')
      )
        return;
      const id = e.altKey && !e.shiftKey && e.code === "KeyL" ? treeCommand : "";
      if (run(id)) e.preventDefault();
    }
    window.addEventListener("orbit:workspace-command", command);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("orbit:workspace-command", command);
      window.removeEventListener("keydown", key);
    };
  }, []);
  return disabled ? undefined : treeCommand;
}
