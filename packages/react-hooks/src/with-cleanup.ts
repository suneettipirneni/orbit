// React Compiler cannot lower try/finally inside a component or hook. Keep
// cleanup in one ordinary async function, including synchronous throws from
// native bridges and early returns from canceled actions.
export async function withCleanup<T>(work: () => Promise<T>, cleanup: () => void): Promise<T> {
  try {
    return await work();
  } finally {
    cleanup();
  }
}
