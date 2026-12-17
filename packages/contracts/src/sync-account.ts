// Public account data. Keep session tokens, device codes and relay secrets
// in their respective owners, outside the workspace renderer.
export type SyncDevice = {
  id: string;
  client: string;
  name: string;
  created: number;
  seen: number;
  paused: boolean;
  approved: boolean;
  status: "available" | "paused" | "expired";
  here: boolean;
  invitation?: string;
  expiresAt?: string;
};
export type SyncCollection = {
  id: string;
  name: string;
  unavailable?: boolean;
  devices: SyncDevice[];
};
export type SyncAccount = {
  canProvision?: boolean;
  id: string;
  name: string;
  email: string;
  collections: SyncCollection[];
  keys: { id: string; name: string; createdAt: string }[];
  password: boolean;
};
export type DeviceChange = { collection: string; device: string } & (
  | { enable: boolean }
  | { name: string }
);
export type AccountAction =
  | {
      action:
        | "read"
        | "cancel"
        | "poll"
        | "signOut"
        | "verify"
        | "passkeys"
        | "provision"
        | "showCode";
    }
  | { action: "join"; code: string }
  | { action: "begin"; origin: string }
  | { action: "change"; change: DeviceChange };
export type AccountPreferences = {
  pairing?: string;
  memoryOnly?: boolean;
  invitation?: boolean;
  origin?: string;
  device?: string;
  code?: string;
  account?: SyncAccount;
  error?: string;
};
