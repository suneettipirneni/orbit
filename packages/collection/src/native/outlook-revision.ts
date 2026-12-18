// The library renders two independent results. The deck tree includes
// names and nesting. Its *collection-wide* seven-day chart reads only
// cards, review history and the scheduler clock (statistics/report.ts).
// A renamed deck needs a new tree, but scanning those tables again would
// compete with the next local command for disk and CPU.
//
// Keep this decision next to the collection owner. React can skip a
// render or two windows can read at different times. The latest packet
// alone cannot tell either window what it missed.
//
//     last library read     committed changes          next chart key
//             A ---------> rename + note edit --------> A
//             A ---------> grade + rename ------------> B
//             B ---------> unknown / manual refresh --> C
//
// The key is local to one open database. It never acknowledges a packet
// or decides whether a grade won. Never use it for a deck-scoped report.
// Moving a deck can change which cards belong to that report.
export function outlookRevision(owner: string) {
  let version = 0;
  let changes: "none" | "unrelated" | "unknown" = "none";
  function observe(keys: readonly string[]) {
    if (changes === "unknown") return;
    const unrelated =
      keys.length > 0 &&
      keys.every((key) => key === "library" || key === "tags" || /^(decks|notes|tags):/.test(key));
    changes = unrelated ? "unrelated" : "unknown";
  }
  function read(today: number, cutoff: number) {
    // With no proof of an unrelated edit, refresh as usual. This also
    // lets a manual reload retry an earlier failed statistics request.
    if (changes !== "unrelated") version++;
    changes = "none";
    return `${owner}/${version}/${today}/${cutoff}`;
  }
  return { observe, read };
}
