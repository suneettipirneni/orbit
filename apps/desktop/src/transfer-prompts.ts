import { randomBytes } from "node:crypto";
import { validDeckPackageOptions, type Commands } from "@orbit/contracts";

type Prompt = NonNullable<Commands["workspacePrompt"]["output"]>;
type Answer = Commands["answerWorkspacePrompt"]["input"];
export const transferTicket = () => randomBytes(16).toString("hex");

export function transferPrompts(changed: () => void) {
  let current: Prompt | null = null;
  let resolve: ((answer: Answer | null) => void) | undefined;
  function clear() {
    const previous = resolve;
    resolve = undefined;
    current = null;
    previous?.(null);
    changed();
  }
  return {
    get current() {
      return current;
    },
    ask(prompt: Omit<Prompt, "ticket">) {
      current = { ...prompt, ticket: transferTicket() };
      const answer = new Promise<Answer | null>((done) => {
        resolve = done;
      });
      changed();
      return answer;
    },
    answer(input: Answer) {
      if (!current || input.ticket !== current.ticket || !resolve)
        throw Error("This confirmation has expired.");
      if (
        input.direction !== undefined ||
        (input.accepted &&
          (current.packageOptions
            ? !validDeckPackageOptions(input.options)
            : input.options !== undefined))
      )
        throw Error("Choose valid import options.");
      const done = resolve;
      resolve = undefined;
      if (input.accepted && current.importCounts) current = { ...current, working: true };
      else current = null;
      changed();
      done(input);
    },
    clear,
  };
}
