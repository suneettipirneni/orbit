// A local row number is useful to look up a record on one device.
// Across two independently edited libraries it can point to a different
// note. Only pair keys that occur exactly once on BOTH sides.
//
//   first             second                  result
//   guid A            guid A, different text  changed
//   guid B, guid B    guid B                  ambiguous on both sides
//   (absent)          guid C                  second only
//
// A missing key is ambiguous, even if there is just one such row.
// Keep counts of affected rows. Dropping the second occurrence in a Map
// would make the preview totals smaller than the source collection.

export class Identities<T> {
  private readonly entries = new Map<string, T | null>();
  count = 0;

  add(key: string, row: T) {
    this.count++;
    this.entries.set(key, key && !this.entries.has(key) ? row : null);
  }

  markUncertain(key: string) {
    this.entries.set(key, null);
  }

  get(key: string) {
    return this.entries.get(key);
  }

  compare(other: Identities<T>, equal: (a: T, b: T) => boolean) {
    let same = 0,
      changed = 0,
      firstOnly = 0,
      secondOnly = 0;
    for (const [key, a] of this.entries) {
      const b = other.get(key);
      if (a === null || b === null) continue;
      if (b === undefined) firstOnly++;
      else if (equal(a, b)) same++;
      else changed++;
    }
    for (const [key, b] of other.entries) {
      if (b !== null && !this.entries.has(key)) secondOnly++;
    }
    return {
      same,
      changed,
      firstOnly,
      secondOnly,
      uncertainFirst: this.count - same - changed - firstOnly,
      uncertainSecond: other.count - same - changed - secondOnly,
    };
  }
}
