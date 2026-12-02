const queues: Readonly<Record<number, string>> = {
  [-3]: "Buried",
  [-2]: "Buried",
  [-1]: "Suspended",
  0: "New",
  1: "Learning",
  2: "Review",
  3: "Learning",
  4: "Preview",
};

export function cardState(queue: number, type: number) {
  return queue >= 0 && type === 3 ? "Relearning" : (queues[queue] ?? "Unknown");
}
