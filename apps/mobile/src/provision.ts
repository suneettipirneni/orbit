import { uuid } from "expo";
import { File } from "expo-file-system";
import { publishExpoSnapshot } from "@orbit/sync-client/expo";
import type { SyncAccount } from "@orbit/contracts";
import {
  reserve,
  request,
  showPairing,
  type Login,
  type PairingMaterial,
} from "@orbit/study-sync/provision";
import { db } from "./collection";

export async function accountFor(login: Login): Promise<SyncAccount> {
  const response = await request(login.origin, "account", undefined, login.token);
  if (!response.ok) throw Error("Sign in with an invited email address.");
  return response.json();
}

export async function provision(login: Login, progress: (value: string) => void) {
  await publishExpoSnapshot(db, {
    reserve: (nonce) => reserve(login, nonce),
    file: (root, ...parts) => new File(root, ...parts),
    uuid: uuid.v4,
    progress(stage) {
      if (stage === "preparing") progress("Preparing your encrypted copy…");
      else if (stage === "publishing") progress("Finishing setup…");
      else progress("Uploading " + stage.done + " of " + stage.total);
    },
  });
}

export async function mobileCode(login: Login, account: SyncAccount) {
  const material = async (renew: boolean): Promise<PairingMaterial> =>
    JSON.parse(await db.pairingMaterial(renew));
  return showPairing(login, account, await material(false), () => material(true));
}
