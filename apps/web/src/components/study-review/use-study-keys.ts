import { useEffect, useEffectEvent } from "react";

type Rating = 1 | 2 | 3 | 4;

export function useStudyKeys(
  run: (
    action: "autoAdvance" | "reveal" | "edit" | "replay" | "current" | "previous" | Rating,
  ) => void,
  answer: boolean,
  active: boolean,
) {
  const keydown = useEffectEvent((event: KeyboardEvent) => {
    if (!active || event.defaultPrevented || event.repeat || event.isComposing || event.metaKey)
      return;
    if (
      !(event.target instanceof Element) ||
      event.target.closest("input,textarea,select,[contenteditable],[role=menu]") ||
      document.querySelector('[role="menu"]')
    )
      return;
    if (event.ctrlKey && event.altKey && event.code === "KeyI") {
      event.preventDefault();
      run("previous");
      return;
    }
    if (event.ctrlKey || event.altKey) return;
    if (event.shiftKey) {
      if (event.code === "KeyA") {
        event.preventDefault();
        run("autoAdvance");
      }
      return;
    }
    const confirm = event.code === "Space" || event.key === "Enter";
    if (confirm && event.target.closest("button,a,[role=button]")) return;
    let action: Parameters<typeof run>[0];
    if (confirm) action = answer ? 3 : "reveal";
    else if (event.key === "e") action = "edit";
    else if (event.key === "r") action = "replay";
    else if (event.key === "i") action = "current";
    else if (answer && /^[1-4]$/.test(event.key)) action = Number(event.key) as Rating;
    else return;
    event.preventDefault();
    run(action);
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keydown(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}
