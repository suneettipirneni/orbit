import type { Call, Commands } from "@orbit/contracts";
type Context = Commands["noteMediaContext"]["output"];

export async function requireCurrentMedia(call: Call, context: Context) {
  const current = await call("noteMediaContext", {});
  if (
    current.collectionId !== context.collectionId ||
    current.directory !== context.directory ||
    current.naming !== context.naming ||
    current.profile !== context.profile
  )
    throw new Error("The open collection changed.");
}
