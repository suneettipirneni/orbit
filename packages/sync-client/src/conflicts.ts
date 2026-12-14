// A conflict decision is a new local command. It refers to a comparison
// that may have changed while the dialog was open. Send only the choice
// and the identity of that comparison, never a reconstructed row from
// the UI. The owner verifies the version and computes any replacement.
//
//   inspect -> show current and retained -> resolve(id, version, choice)
//                                              |           |
//                                      stale: reread    saved: wake sync
//
// All resolutions share a lane because each receipt replaces the counts
// for the whole inbox. Two clicks on one entry share the first decision.

import type {
  ConflictDecision,
  ConflictDescription,
  ConflictEntry,
  ConflictHost,
  ConflictInbox,
  ConflictPage,
  ConflictRating,
} from "./conflict-types.ts";
import type { SyncClient, SyncState } from "./types.ts";
import type { WritableStore } from "./store.ts";

// The local owner authenticates the version and builds the compensating
// changes. UI code never gets a generic write primitive or the replica key.
export function createInbox(
  host: ConflictHost | undefined,
  submit: SyncClient["mutate"],
  status: WritableStore<SyncState>,
  check: () => void,
): ConflictInbox {
  return {
    async inspect(before = null, cardId) {
      check();
      if (!host) return { entries: [], total: 0, next: null };
      if (cardId === undefined) return host.inspect(before);
      if (!/^[1-9]\d*$/.test(cardId)) throw Error("Invalid review card.");
      const page = await host.inspect(before, cardId);
      // A host from before per-card inspection may silently ignore the
      // second argument. Never offer a restore for a different card.
      if (page.entries.some((entry) => entry.kind !== "review" || entry.subject !== cardId))
        throw Error("This collection could not isolate the card’s saved answers.");
      return page;
    },
    resolve({ id, version, choice }) {
      check();
      if (!host) throw Error("This profile has no conflict journal.");
      return submit(
        async (input: ConflictDecision) => {
          const result = await host.resolve(input);
          const prior = status.getSnapshot();
          status.publish(
            Object.freeze({ ...prior, conflicts: result.remaining, pending: result.pending }),
          );
          return result;
        },
        { id, version, choice },
        {
          lane: "conflicts",
          id: "resolve/" + id,
          affects: choice === "restore" ? ["collection"] : [],
        },
      );
    },
  };
}

const ratingNames = ["", "Again", "Hard", "Good", "Easy"];

export function describeRating(review?: ConflictRating | null) {
  if (!review) return "No active review";
  const label = ratingNames[review.rating];
  const interval = review.interval < 0 ? -review.interval + " s" : review.interval + " d";
  const when = new Date(review.timestamp).toLocaleString();
  const spent = (review.milliseconds / 1000).toFixed(1);
  return label + " · " + when + "\nInterval " + interval + " · " + spent + " s spent";
}

// Render plain strings on every host. A note may contain arbitrary HTML
// and should never run as markup inside a conflict comparison.
export function describeConflict(entry: ConflictEntry): ConflictDescription {
  if (entry.kind === "import" && entry.batch) {
    const { notes, cards, sample } = entry.batch;
    const fronts = sample.map((value) => value.trim()).filter(Boolean);
    return {
      title: "Import · " + notes.toLocaleString() + " notes · " + cards.toLocaleString() + " cards",
      fields: [],
      sample: fronts.length ? "Sample from this import\n" + fronts.join("\n") : undefined,
      explanation:
        entry.canRestore && entry.restoreDeck
          ? "Restoring adds the entire import to “" +
            entry.restoreDeck +
            "”. Deleted decks stay removed."
          : "Orbit couldn’t verify every note and card. The entire import stays in the archive.",
    };
  }
  if (entry.kind === "note" && entry.restoreDeck) {
    return {
      title: "Note from a deleted deck",
      fields: entry.fields,
      explanation:
        "Restoring adds this note and its cards to “" +
        entry.restoreDeck +
        "”. The deleted deck stays removed.",
    };
  }
  if (entry.kind === "search") {
    return {
      title: entry.fields.length > 1 ? "Saved search rename" : "Saved search",
      fields: entry.fields,
      explanation: entry.canRestore
        ? "Restoring applies the retained searches and deletes any marked as removed."
        : "These searches already match the retained version.",
    };
  }
  if (entry.kind === "review" && entry.retainedReviews && entry.retainedReviews.length > 1) {
    const reviews = entry.retainedReviews;
    return {
      title: entry.caption || "Card " + entry.subject,
      fields: [
        {
          name: "Review history",
          current: describeRating(entry.current),
          retained: reviews.map((review, i) => i + 1 + ". " + describeRating(review)).join("\n\n"),
          base: null,
        },
      ],
      explanation: entry.canRestore
        ? "Restoring replaces the current answer with these " +
          reviews.length +
          " answers. The last one sets the schedule."
        : "The current schedule can’t safely be replaced. These " +
          reviews.length +
          " linked answers stay in the archive together.",
    };
  }
  const title =
    entry.kind === "review"
      ? entry.caption || "Card " + entry.subject
      : entry.kind === "note"
        ? "Note " + entry.subject
        : "Collection change " + entry.cursor;
  const fields =
    entry.kind === "review"
      ? [
          {
            name: "Rating",
            current: describeRating(entry.current),
            retained: describeRating(entry.retained),
            base: null,
          },
        ]
      : entry.fields;
  const explanation =
    entry.kind === "review"
      ? entry.canRestore
        ? "Restoring replaces the current rating, interval and schedule. Only one answer will count."
        : "The current schedule can’t safely be replaced. The retained rating stays in the archive."
      : entry.canRestore
        ? "Restoring replaces the shown fields, including formatting."
        : "This change needs manual editing. The archived version will be kept.";
  return { title, fields, explanation };
}

// Summarize the newest *branch*, which may contain several grades. The
// server orders branches by cursor. Sorting by the device clock could
// put a phone with the wrong date ahead of a later accepted operation.
export function describeRetainedAnswers(page?: ConflictPage) {
  const newest = page?.entries[0];
  if (!newest?.retained || newest.kind !== "review") return "";
  const sequence = newest.retainedReviews ?? [newest.retained];
  const grades = sequence.map((grade) => ratingNames[grade.rating]).join(" → ");
  const when = new Date(newest.retained.timestamp).toLocaleString();
  const more = page && page.total > 1 ? " · " + (page.total - 1) + " more" : "";
  return grades + " · " + when + more;
}
