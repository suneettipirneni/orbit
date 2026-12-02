/** Commit the next profile only after the current collection has closed cleanly. */
export function profileTransition(
  active: string,
  available: () => Promise<string[]>,
  save: (name: string) => Promise<void>,
  requestExit: () => void,
  relaunch: () => void,
) {
  let next: string | undefined;
  let operation: (() => Promise<string>) | undefined;
  let finishing = false;
  return {
    get pending() {
      return !!next || !!operation || finishing;
    },
    cancel() {
      if (!finishing) {
        next = undefined;
        operation = undefined;
      }
    },
    defer(afterClose: () => Promise<string>) {
      if (next || operation || finishing) throw Error("A profile switch is already in progress.");
      operation = afterClose;
      requestExit();
    },
    async select(name: string) {
      if (name === active) return;
      if (next || operation || finishing) throw Error("A profile switch is already in progress.");
      if (!(await available()).includes(name)) throw Error("This profile is no longer available.");
      if (next || operation || finishing) throw Error("A profile switch is already in progress.");
      next = name;
      requestExit();
    },
    async closed(code: number) {
      if (finishing) return;
      finishing = true;
      if (code !== 0) return;
      if (operation) next = await operation();
      if (!next) return;
      if (!(await available()).includes(next))
        throw Error("The selected profile is no longer available.");
      await save(next);
      relaunch();
    },
  };
}
