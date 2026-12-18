import { submitCommand } from "@orbit/contracts";
import { useRef } from "react";
import { uuid } from "expo";

// Remember one unresolved draft for the lifetime of this editor. If the
// owner is unavailable even for lookup, a manual Save of the same draft
// reuses the ticket. A changed draft always starts a new command.
export function useEditCommand() {
  const last = useRef<{ input: string; ticket: string } | null>(null);
  return (
    input: string,
    submit: (ticket: string) => Promise<string>,
    saved: (ticket: string) => Promise<boolean>,
  ) => {
    const ticket =
      last.current?.input === input
        ? last.current.ticket
        : uuid.v4().replaceAll("-", "").toLowerCase();
    last.current = { input, ticket };
    // The shared editor returns the JSON string "null" on success or
    // the current revision on a stale write. A failed lookup returns JavaScript null.
    return submitCommand(ticket, submit, async (id) => ((await saved(id)) ? "null" : null));
  };
}
