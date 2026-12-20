/** Public certificates and sealed object digests only. The owner keeps the
 * signing seed and the private snapshot key in platform credential storage. */
export type EnrollmentPlan = {
  ids: string[];
  generation: string;
  grants: unknown[];
  manifest: string;
};
export interface ExpoEnrollment {
  /** Native directory holding device enrollment data. */
  readonly orbitEnrollmentDirectory: string;
  /** Stages enrollment data before publication. */
  stageOrbit(endpoint: string, nonce: string, resume: boolean): Promise<void>;
  /** Marks enrollment as being published. */
  publishingOrbit(nonce: string): Promise<void>;
  /** Completes the native enrollment flow. */
  finishOrbit(): Promise<void>;
}

interface Reservation {
  /** Address used to reach this resource. */
  url: string;
  /** Whether this request created the reservation. */
  created: boolean;
  /** Transfers the reserved resource. */
  transfer(
    plan: EnrollmentPlan,
    read: (digest: string) => Promise<Uint8Array>,
    progress: (done: number, total: number) => void,
  ): Promise<void>;
  /** Publishes the staged resource. */
  publish(plan: EnrollmentPlan): Promise<void>;
}

const busy = new WeakSet<ExpoEnrollment>();

// A second tap must never discard the staging directory under an upload.
// After a lost POST response the server can already have the objects. Reuse
// the original plan and nonce until the owner installs that exact profile.
export async function publishExpoSnapshot(
  db: ExpoEnrollment,
  options: {
    reserve(nonce: string): Promise<Reservation>;
    uuid(): string;
    file(
      directory: string,
      ...parts: string[]
    ): {
      readonly exists: boolean;
      text(): Promise<string>;
      bytes(): Promise<Uint8Array>;
    };
    progress(stage: "preparing" | "publishing" | { done: number; total: number }): void;
  },
) {
  if (busy.has(db)) throw Error("Setup is already in progress.");
  busy.add(db);
  try {
    const root = db.orbitEnrollmentDirectory;
    const pending = options.file(root, "pending");
    // The relay binds the reservation to one account and a 64-digit ID.
    // Reuse the original ID if it might have accepted our previous POST.
    const resume = pending.exists;
    const nonce = resume
      ? await pending.text()
      : (options.uuid() + options.uuid()).replaceAll("-", "").toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(nonce)) throw Error("Invalid enrollment reservation.");
    const job = await options.reserve(nonce);
    options.progress("preparing");
    await db.stageOrbit(job.url, nonce, resume);
    const plan: EnrollmentPlan = JSON.parse(await options.file(root, "plan").text());
    if (!job.created) {
      await job.transfer(
        plan,
        async (id) => {
          if (!/^[a-f0-9]{64}$/.test(id)) throw Error("Invalid snapshot object.");
          return options.file(root, "objects", id).bytes();
        },
        (done, total) => options.progress({ done, total }),
      );
    }
    if (!resume) await db.publishingOrbit(nonce);
    options.progress("publishing");
    await job.publish(plan);
    await db.finishOrbit();
  } finally {
    busy.delete(db);
  }
}
