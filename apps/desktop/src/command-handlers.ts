import type { Call, Commands } from "@orbit/contracts";

// Each desktop layer intercepts a subset of the owner's commands. Index
// with the original command key so input and receipt stay paired in queues.
export type CommandHandlers = {
  [K in keyof Commands]?: (input: Commands[K]["input"]) => Promise<Commands[K]["output"]>;
};

export function withHandlers(owner: Call, handlers: CommandHandlers): Call {
  return (command, input) => {
    const handle = handlers[command];
    return handle ? handle(input) : owner(command, input);
  };
}
