import type { SyncAccount } from "@orbit/contracts";
import {
  reserve,
  request,
  showPairing,
  type Login,
  type Snapshot,
  type PairingMaterial,
} from "@orbit/study-sync/provision";
import { db } from "./collection";

export async function accountFor(login: Login): Promise<SyncAccount> {
  const response = await request(login.origin, "account", undefined, login.token);
  if (!response.ok) throw Error("Sign in with an invited email address.");
  return response.json();
}

export async function provision(login: Login, progress: (value: string) => void) {
  const nonce = db.enrollmentNonce();
  const job = await reserve(login, nonce);
  progress("Preparing your encrypted copy…");
  const plan: Snapshot = JSON.parse(await db.stageOrbit(job.url));
  if (!job.created) {
    await job.transfer(
      plan,
      (id) => db.orbitObject(id),
      (done, total) => progress("Uploading " + done + " of " + total),
    );
  }
  // From this point the server might have accepted the snapshot. Preserve
  // its exact keys and nonce until the paired folder is safely installed.
  await db.publishingOrbit(nonce);
  progress("Finishing setup…");
  await job.publish(plan);
  await db.finishOrbit();
}

export async function mobileCode(login: Login, account: SyncAccount) {
  const material = async (renew: boolean): Promise<PairingMaterial> =>
    JSON.parse(await db.pairingMaterial(renew));
  return showPairing(login, account, await material(false), () => material(true));
}
