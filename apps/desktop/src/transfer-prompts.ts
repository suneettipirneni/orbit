import { randomBytes } from "node:crypto";
import { validDeckPackageOptions, type Commands } from "@orbit/contracts";

type Prompt = NonNullable<Commands["workspacePrompt"]["output"]>;
type Answer = Commands["answerWorkspacePrompt"]["input"];
export const transferTicket = () => randomBytes(16).toString("hex");

type Question = Omit<Prompt, "ticket" | "working">;
type Presentation =
  | {
      kind: "asking";
      prompt: Question & { ticket: string };
      resolve: (answer: Answer | null) => void;
    }
  | { kind: "working"; prompt: Prompt & { working: true } };

export function transferPrompts(changed: () => void) {
  let current: Presentation | undefined;
  function clear() {
    const previous = current;
    current = undefined;
    if (previous?.kind === "asking") previous.resolve(null);
    changed();
  }
  return {
    get current() {
      return current?.prompt ?? null;
    },
    ask(prompt: Question) {
      // The import report replaces the progress notice. Replacing an
      // unanswered question would strand the caller waiting for its ticket.
      if (current?.kind === "asking") throw Error("A confirmation is already open.");
      const answer = new Promise<Answer | null>((resolve) => {
        current = { kind: "asking", prompt: { ...prompt, ticket: transferTicket() }, resolve };
      });
      changed();
      return answer;
    },
    answer(input: Answer) {
      if (current?.kind !== "asking" || input.ticket !== current.prompt.ticket)
        throw Error("This confirmation has expired.");
      if (
        input.direction !== undefined ||
        (input.accepted &&
          (current.prompt.packageOptions
            ? !validDeckPackageOptions(input.options)
            : input.options !== undefined))
      )
        throw Error("Choose valid import options.");
      const { prompt, resolve } = current;
      current =
        input.accepted && prompt.importCounts
          ? { kind: "working", prompt: { ...prompt, working: true } }
          : undefined;
      changed();
      resolve(input);
    },
    clear,
  };
}
