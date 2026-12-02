import type { Commands, Library } from "@orbit/contracts";

const token = location.hash.slice(1) || sessionStorage.getItem("orbit-session");
if (location.hash) {
  sessionStorage.setItem("orbit-session", location.hash.slice(1));
  history.replaceState(null, "", location.pathname + location.search);
}
export async function request<K extends keyof Commands>(
  command: K,
  input: Commands[K]["input"],
): Promise<Commands[K]["output"]> {
  const response = await fetch("/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ command, input }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not reach the collection.");
  return result;
}
export async function getLibrary() {
  const library = (await request("library", {})) as Library & { desktop: boolean };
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
