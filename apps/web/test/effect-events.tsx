import { useState, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { useTimeout } from "@orbit/react-hooks";
import { useEventListener } from "@orbit/ui/hooks/use-event-listener";

export function Listener() {
  const [value, set] = useState(0);
  const [enabled, toggle] = useState(false);
  useEventListener("window", "keydown", () => document.body.append("event" + value), {
    enabled,
    capture: true,
  });
  useTimeout("timer", enabled ? 1000 : null, (label) => document.body.append(label + value));
  return (
    <>
      <button onClick={() => toggle(!enabled)}>Toggle</button>
      <button onClick={() => set(value + 1)}>Edit {value}</button>
    </>
  );
}
createRoot(document.body.appendChild(document.createElement("main"))).render(
  <StrictMode>
    <Listener />
  </StrictMode>,
);
