import type { Commands, Library } from "@orbit/contracts";

export type LocalCommit = { scope: "review" | "workspace"; upload: boolean; tables?: string[] };

const token = location.hash.slice(1) || sessionStorage.getItem("orbit-session");
if (location.hash) {
  sessionStorage.setItem("orbit-session", location.hash.slice(1));
  history.replaceState(null, "", location.pathname + location.search);
}
export async function request<K extends keyof Commands>(
  command: K,
  input: Commands[K]["input"],
  signal?: AbortSignal,
): Promise<Commands[K]["output"]> {
  const response = await fetch("/api", {
    signal,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ command, input }),
  });
  const result = await response.json();
  // The owner committed before sending the original response. If that
  // response was lost, its notification headers were lost with it.
  //
  //   grade -> owner saves -> response lost
  //   receipt for this session + turn + rating -> wake uploader and tabs
  //
  // A grade receipt can have next: null (the last card) or omit next
  // (reread the queue). Only a null receipt means no match. The original
  // changed keys are gone, so let other reviewers recheck their turn.
  const recovered =
    response.ok &&
    ((command === "saveNoteResult" && result === true) ||
      ((command === "organizeDeckResult" || command === "studyGradeResult") && result != null));
  const tables = response.headers.get("Orbit-Tables")?.split(",");
  const scope = recovered ? "review" : response.headers.get("Orbit-Local-Commit");
  const activity = response.headers.get("Orbit-Sync-Activity");
  const upload = recovered || activity === "1" || activity === "peers";
  if (scope === "review" || scope === "workspace")
    window.dispatchEvent(
      new CustomEvent<LocalCommit>("orbit:localCommit", { detail: { scope, upload, tables } }),
    );
  if (activity === "1" || (recovered && command !== "studyGradeResult"))
    window.dispatchEvent(new Event("orbit:syncActivity"));
  if (!response.ok) throw new Error(result.error || "Could not reach the collection.");
  return result;
}
export async function getLibrary(signal?: AbortSignal) {
  const library = (await request("library", {}, signal)) as Library & { desktop: boolean };
  return { ...library, fetchedAt: Date.now() };
}

export async function attachment(name: string, file?: File, signal?: AbortSignal) {
  const response = await fetch("/note-media?" + new URLSearchParams({ name }), {
    method: file ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token },
    body: file,
    signal,
  });
  if (!response.ok) throw new Error((await response.json()).error || "Could not load attachment.");
  return response;
}

// Attachment history is binary. Keep authorization in the request headers,
// never in a link that could end up in history or a saved filename.
export async function retainedAttachment(cursor: number, digest: string) {
  const response = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ command: "downloadRetainedAttachment", input: { cursor, digest } }),
  });
  if (!response.ok || response.headers.get("Content-Type") !== "application/octet-stream")
    throw Error("Could not read this saved copy.");
  return response.blob();
}
