// Start work in the event or entry point. Keep a stable promise through retries
// and surface recoverable request failures in the surrounding screen.
export async function readResult<T>(request: Promise<T>) {
  try {
    return { data: await request, error: undefined };
  } catch (reason) {
    return {
      data: undefined,
      error: reason instanceof Error ? reason.message : "Unable to load data.",
    };
  }
}

// Bridge reads that can only start on commit (for example an active screen)
// to a child Suspense boundary. Creating the promise starts no I/O.
export function pendingRead<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
