import { randomUUID } from "node:crypto";
import type { Commands, WorkspacePrompt } from "@orbit/contracts";

type Answer = Commands["answerWorkspacePrompt"]["input"];
export function syncPrompts(notify: (event: string) => void) {
  let current: WorkspacePrompt | null = null;
  let action: ((answer: Answer) => void | Promise<void>) | undefined;
  function clear() {
    current = null;
    action = undefined;
    notify("promptChanged");
  }
  function show(prompt: Omit<WorkspacePrompt, "ticket">, callback?: typeof action) {
    current = { ...prompt, ticket: randomUUID().replaceAll("-", "") };
    action = callback;
    notify("promptChanged");
  }
  async function answer(input: Answer) {
    if (!current || input.ticket !== current.ticket) throw Error("This confirmation has expired.");
    if (
      input.options ||
      (input.direction && (!input.accepted || !current.fullSync)) ||
      (current.fullSync &&
        input.accepted &&
        (!input.direction || !current.fullSync.directions.includes(input.direction)))
    )
      throw Error("Choose an available sync direction.");
    const callback = action;
    if (!current.transfer) clear();
    await callback?.(input);
    return null;
  }
  return {
    get current() {
      return current;
    },
    show,
    answer,
    clear,
    update(transfer: WorkspacePrompt["transfer"]) {
      if (!current?.transfer || JSON.stringify(transfer) === JSON.stringify(current.transfer))
        return;
      current = { ...current, transfer };
      notify("promptChanged");
    },
  };
}
