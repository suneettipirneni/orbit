// A seed is a number that reproduces the same choices. A failing run can
// print the seed instead of saving a private collection or encrypted log.
// Only the order of events is repeatable. The databases, credentials and
// encryption nonces are fresh on every run.
//
// One round starts with three devices looking at the same card and note.
// Each goes offline, answers the card, edits a field and renames the deck.
// Shuffle their buttons independently from the order they reconnect.
//
//   order      review           front          back          deck
//   phone      Good             Mercury        -             Space
//   tablet     Easy             -              Planet        Astronomy
//   Mac        Again            Venus          -             Planets
//   result     Good             Mercury        Planet        Planets
//
// Only the first answer counts. The Mac's front competes with the phone's
// front. The tablet's back is independent. A plain deck rename follows
// the last assignment. Keep all three rejected alternatives for review.
// Compute this little reference model without calling Orbit or inspecting
// server verdicts. Agreement between clients alone could hide a shared bug.

type Action = "grade" | "edit" | "rename";
type Device = "Mac" | "phone" | "tablet";

export function scenario(seed: number) {
  // A small linear congruential generator is enough for permutations.
  // Use the upper bits instead of taking a remainder of the low bits.
  let state = seed;
  function pick(size: number) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * size);
  }
  function shuffle<T>(items: T[]) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  return (round: number) => {
    const ratings = shuffle<"AGAIN" | "GOOD" | "EASY">(["AGAIN", "GOOD", "EASY"]);
    const shared = pick(2);
    // Every run includes both a competing edit and an independent edit.
    const fields = shuffle([shared, shared, 1 - shared]);
    const devices = shuffle<Device>(["Mac", "phone", "tablet"]);
    const order = devices.map((device, index) => ({
      device,
      actions: shuffle<Action>(["grade", "edit", "rename"]),
      rating: ratings[index],
      elapsed: 1000 + round * 10 + index,
      field: fields[index],
      text: `Field from ${device} in round ${round}`,
      title: `Deck from ${device} in round ${round}`,
      // Each upload adds three positions to the page available to that
      // device. Stop before at least one echo, even for the last writer.
      take: pick(3 * (index + 1)),
    }));
    const first = order[0];
    const expected = {
      title: order[order.length - 1].title,
      fields: [0, 1].map((field) => order.find((writer) => writer.field === field)!.text),
      ease: { AGAIN: 1, GOOD: 3, EASY: 4 }[first.rating],
      elapsed: first.elapsed,
    };
    return { order, expected, finish: shuffle([...devices]) };
  };
}
