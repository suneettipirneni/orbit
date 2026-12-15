import { passkey, getAuthenticatorName } from "@better-auth/passkey";
import { APIError } from "better-auth/api";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

export const signup = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.email().max(254).toLowerCase(),
});

export function passkeys(url: URL) {
  return passkey({
    rpName: "Orbit Sync",
    rpID: url.hostname,
    origin: url.origin,
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    registration: {
      requireSession: false,
      // For sign-up, Better Auth keeps this context in the single-use
      // challenge. Only a new user may be created from an email address.
      async resolveUser({ ctx, context }) {
        if (!context) throw new APIError("UNAUTHORIZED");
        const { name, email } = signup.parse(JSON.parse(context));
        if (await ctx.context.internalAdapter.findUserByEmail(email))
          throw new APIError("CONFLICT");
        return { id: randomUUID(), name: email, displayName: name };
      },
      async afterVerification({ ctx, context, verification }) {
        const name = getAuthenticatorName(verification.registrationInfo?.aaguid ?? "") ?? "Passkey";
        // For an additional key the plugin verifies the original session
        // and keeps its user ID. No email-based account linking.
        if (!context) return { name };
        const profile = signup.parse(JSON.parse(context));
        const user = await ctx.context.internalAdapter.createUser(
          { ...profile, emailVerified: false },
          { method: "passkey" },
        );
        return { userId: user.id, name };
      },
    },
  });
}

export function loginMethods(db: DatabaseSync, userId: string) {
  const keys = db
    .prepare("SELECT id,name,createdAt FROM passkey WHERE userId=? ORDER BY createdAt")
    .all(userId) as { id: string; name: string; createdAt: string }[];
  const password = !!db
    .prepare(
      "SELECT 1 FROM account WHERE userId=? AND providerId='credential' AND password IS NOT NULL",
    )
    .get(userId);
  return { keys, password };
}

// A single conditional delete prevents concurrent removals from leaving a
// passkey-only account with no way to sign in.
export function removePasskey(db: DatabaseSync, userId: string, id: string) {
  return (
    db
      .prepare(`DELETE FROM passkey WHERE userId=?1 AND id=?2 AND
    (EXISTS (SELECT 1 FROM passkey WHERE userId=?1 AND id<>?2) OR
     EXISTS (SELECT 1 FROM account WHERE userId=?1 AND providerId='credential' AND password IS NOT NULL))`)
      .run({ "?1": userId, "?2": id }).changes === 1
  );
}
