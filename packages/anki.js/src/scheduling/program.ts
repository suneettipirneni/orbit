const ratings = ["again", "hard", "good", "easy"] as const;
export type SchedulingStates = Record<
  "current" | (typeof ratings)[number],
  Record<string, unknown>
>;

/** Build a JSON-only scheduling program for an isolated JS execution context.
 * This does not sandbox code: callers must supply an isolated runtime.
 */
export function schedulingProgram(
  source: string,
  states: SchedulingStates,
  context: object,
  customData: string,
): string {
  const input = JSON.stringify({ states, context, customData });
  return `(async () => {
      const input = JSON.parse(${JSON.stringify(input)});
      input.context.seed = BigInt(input.context.seed ?? 0);
      const states = input.states;
      states.current.customData = input.customData;
      const parse = () => { try { return JSON.parse(input.customData); } catch { return {}; } };
      const customData = { again: parse(), hard: parse(), good: parse(), easy: parse() };
      await (async (states, customData, ctx) => {
${source}
      })(states, customData, input.context);
      for (const rating of ["again", "hard", "good", "easy"])
        states[rating].customData = JSON.stringify(customData[rating]);
      return JSON.stringify(states);
    })()`;
}
