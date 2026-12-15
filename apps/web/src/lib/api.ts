import type { Commands, Library } from "@orbit/contracts";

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
  // A dropped save response also dropped its change notification. A
  // positive receipt lets us wake the uploader and refresh other tabs.
  // The exact changed keys were consumed on the original request. Treat
  // the current review as potentially stale so it can recheck its turn.
  const recovered =
    response.ok &&
    ((command === "saveNoteResult" && result === true) ||
      (command === "organizeDeckResult" && result != null));
  const commit = recovered ? "review" : response.headers.get("Orbit-Local-Commit");
  if (commit === "review" || commit === "workspace")
    window.dispatchEvent(new CustomEvent("orbit:localCommit", { detail: commit }));
  if (!response.ok) throw new Error(result.error || "Could not reach the collection.");
  if (recovered || response.headers.get("Orbit-Sync-Activity") === "1")
    window.dispatchEvent(new Event("orbit:syncActivity"));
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
