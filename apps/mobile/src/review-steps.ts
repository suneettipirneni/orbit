// Both arrays are newest first. Only a just-committed grade can add a
// receipt. Stop at the first foreign step, even if a previous session's
// grade is still reachable deeper in the native stack.
export function reviewSteps(local: number[], native: number[], source: "grade" | "refresh") {
  const added = source === "grade" ? 1 : 0;
  const end = native.findIndex((step, i) => i >= added && step !== local[i - added]);
  return end < 0 ? native : native.slice(0, end);
}
