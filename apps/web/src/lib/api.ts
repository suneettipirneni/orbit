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
  const commit = response.headers.get("Orbit-Local-Commit");
  if (commit === "review" || commit === "workspace")
    window.dispatchEvent(new CustomEvent("orbit:localCommit", { detail: commit }));
  if (!response.ok) throw new Error(result.error || "Could not reach the collection.");
  if (response.headers.get("Orbit-Sync-Activity") === "1")
    window.dispatchEvent(new Event("orbit:syncActivity"));
  return result;
}
export async function getLibrary(signal?: AbortSignal) {
  try {
    const library = (await request("library", {}, signal)) as Library & { desktop: boolean };
    return { data: { ...library, fetchedAt: Date.now() }, error: "" };
  } catch (error) {
    return {
      data: undefined,
      error: error instanceof Error ? error.message : "Unable to load collection.",
    };
  }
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
