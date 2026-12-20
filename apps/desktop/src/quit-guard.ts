import { randomUUID } from "node:crypto";

type Phase =
  | { kind: "unready" | "ready" }
  | { kind: "confirming"; ticket: string }
  | { kind: "stopping" }
  | { kind: "exited"; requested: boolean };

// Both the window and the application can ask to quit. Only the renderer
// that received the current ticket can release a pending confirmation.
export function quitGuard(ask: (id: string) => void, stop: () => void, cancel: () => void) {
  let phase: Phase = { kind: "unready" };
  function proceed() {
    phase = { kind: "stopping" };
    stop();
  }
  return {
    ready(value: boolean) {
      if (phase.kind === "stopping" || phase.kind === "exited") return;
      if (phase.kind === "confirming") {
        if (value) return;
        phase = { kind: "unready" };
        cancel();
      } else phase = { kind: value ? "ready" : "unready" };
    },
    begin(canAsk: boolean) {
      if (phase.kind === "unready" || (phase.kind === "ready" && !canAsk)) return proceed();
      if (phase.kind !== "ready") return;
      phase = { kind: "confirming", ticket: randomUUID() };
      ask(phase.ticket);
    },
    respond(id: unknown, accepted: unknown) {
      if (phase.kind !== "confirming" || phase.ticket !== id || typeof accepted !== "boolean")
        return;
      if (accepted) return proceed();
      phase = { kind: "ready" };
      cancel();
    },
    get pending() {
      return phase.kind === "confirming" || phase.kind === "stopping";
    },
    get exited() {
      return phase.kind === "exited";
    },
    // Keep the cause after exit so startup errors still surface when
    // the engine died without a deliberate shutdown.
    get stopping() {
      return phase.kind === "stopping" || (phase.kind === "exited" && phase.requested);
    },
    allowExit() {
      if (phase.kind !== "exited") phase = { kind: "exited", requested: phase.kind === "stopping" };
    },
  };
}
