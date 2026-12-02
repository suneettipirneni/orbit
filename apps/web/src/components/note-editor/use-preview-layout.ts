import { useState, useSyncExternalStore } from "react";
const query = window.matchMedia("(min-width: 1180px)");
function subscribe(change: () => void) {
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}
export function usePreviewLayout(defaultOpen = true) {
  const wide = useSyncExternalStore(subscribe, () => query.matches);
  const [choice, setChoice] = useState<{ wide: boolean; open: boolean }>();
  const open = choice?.wide === wide ? choice.open : wide && defaultOpen;
  return { open, toggle: () => setChoice({ wide, open: !open }) };
}
