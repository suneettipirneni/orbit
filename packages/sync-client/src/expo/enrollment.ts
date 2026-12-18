/** Public certificates and sealed object digests only. The owner keeps the
 * signing seed and the private snapshot key in platform credential storage. */
export type EnrollmentPlan = {
  ids: string[];
  generation: string;
  grants: unknown[];
  manifest: string;
};
export interface ExpoEnrollment {
  readonly orbitObjectsDirectory: string;
  enrollmentNonce(): string;
  stageOrbit(endpoint: string): Promise<string>;
  publishingOrbit(nonce: string): Promise<void>;
  finishOrbit(): Promise<void>;
}

interface Reservation {
  url: string;
  created: boolean;
  transfer(
    plan: EnrollmentPlan,
    read: (digest: string) => Promise<Uint8Array>,
    progress: (done: number, total: number) => void,
  ): Promise<void>;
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
    read(directory: string, digest: string): Promise<Uint8Array>;
    progress(stage: "preparing" | "publishing" | { done: number; total: number }): void;
  },
) {
  if (busy.has(db)) throw Error("Setup is already in progress.");
  busy.add(db);
  try {
    const nonce = db.enrollmentNonce();
    const job = await options.reserve(nonce);
    options.progress("preparing");
    const plan: EnrollmentPlan = JSON.parse(await db.stageOrbit(job.url));
    if (!job.created) {
      await job.transfer(
        plan,
        async (id) => {
          if (!/^[a-f0-9]{64}$/.test(id)) throw Error("Invalid snapshot object.");
          return options.read(db.orbitObjectsDirectory, id);
        },
        (done, total) => options.progress({ done, total }),
      );
    }
    await db.publishingOrbit(nonce);
    options.progress("publishing");
    await job.publish(plan);
    await db.finishOrbit();
  } finally {
    busy.delete(db);
  }
}
