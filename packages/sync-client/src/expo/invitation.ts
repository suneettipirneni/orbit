// Accept an Expo File structurally so desktop and tests need no Expo runtime.
// Only read the picker's disposable local copy. The native host validates
// the invitation again before attaching credentials or contacting a relay.
interface InvitationFile {
  readonly uri: string;
  readonly size: number;
  bytes(): Promise<Uint8Array>;
}

export async function readExpoInvitation(file: InvitationFile, name: string) {
  if (!name.toLowerCase().endsWith(".orbit") || !file.uri.startsWith("file://"))
    throw Error("Choose the local .orbit invitation created on your Mac.");
  const size = file.size;
  if (!(size > 0 && size <= 4096)) throw Error("Invalid Orbit invitation size.");
  const bytes = await file.bytes();
  if (bytes.length !== size) throw Error("The invitation changed while reading it.");
  return new TextDecoder().decode(bytes);
}
