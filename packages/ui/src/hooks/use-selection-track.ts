import { useLayoutEffect, useState } from "react";

/** Slide the backing plate independently of labels, focus rings and hit targets. */
export function useSelectionTrack<T extends HTMLElement>(value: unknown) {
  const [group, setGroup] = useState<T | null>(null);
  useLayoutEffect(() => {
    if (!group) return;
    const item = group.querySelector<HTMLElement>('[aria-current="page"], [aria-pressed="true"]');
    if (!item) {
      group.removeAttribute("data-tracked");
      return;
    }

    function measure() {
      if (!group || !item || !item.offsetWidth) return;
      // Layout coordinates stay stable during a parent dialog or button transform.
      let x = 0;
      let y = 0;
      for (
        let node: HTMLElement | null = item;
        node && node !== group;
        node = node.offsetParent as HTMLElement | null
      ) {
        x += node.offsetLeft;
        y += node.offsetTop;
      }
      group.style.setProperty("--track-offset", x + "px " + y + "px");
      group.style.setProperty("--track-width", item.offsetWidth + "px");
      group.style.setProperty("--track-height", item.offsetHeight + "px");
      group.setAttribute("data-tracked", "");
    }

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(group);
    for (const child of group.children) observer.observe(child);
    return () => observer.disconnect();
  }, [group, value]);
  return setGroup;
}
