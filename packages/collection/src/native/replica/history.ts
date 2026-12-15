// Walk two logs in time order, retaining one row per side. Long-time
// users can have millions of reviews for a few thousand cards. A Map
// containing every past answer would dominate memory during pairing.
//
//   first    10  15      20  -> end
//   second   10      17  20  -> end
//             =   <   >   ?
//   10 only matches if the card, grade, timing and intervals all agree.
//   20 on different cards is a collision, even for two identical grades.

import type { Collection } from "./collection.ts";

function* history(source: Collection) {
  const rows = source.db.prepare(`SELECT id, cid, ease,
      json_array(ease,ivl,lastIvl,factor,time,type) AS payload
    FROM revlog ORDER BY id`);
  rows.setReadBigInts(true);
  for (const row of rows.iterate()) {
    const card = source.byCard.get(String(row.cid));
    const grade = Number(row.ease) > 0;
    if (grade && card) card.note.reviews++;
    const reference = card && source.cards.get(card.reference) ? card.reference : undefined;
    yield { time: row.id as bigint, grade, card, reference, payload: row.payload };
  }
}

export function compareHistory(first: Collection, second: Collection) {
  const left = history(first);
  const right = history(second);
  const collisions = new Set<string>();
  const reviews = {
    same: 0,
    firstOnly: 0,
    secondOnly: 0,
    conflictingFirst: 0,
    conflictingSecond: 0,
    uncertainFirst: 0,
    uncertainSecond: 0,
  };
  let a = left.next().value;
  let b = right.next().value;
  while (a || b) {
    if (a && (!b || a.time < b.time)) {
      if (a.grade) reviews[a.reference ? "firstOnly" : "uncertainFirst"]++;
      a = left.next().value;
    } else if (b && (!a || b.time < a.time)) {
      if (b.grade) reviews[b.reference ? "secondOnly" : "uncertainSecond"]++;
      b = right.next().value;
    } else if (a && b) {
      // A deleted card may still have history. It participates in
      // timestamp collision checks even if its note can no longer be
      // identified. Administrative rows (ease=0) also occupy IDs.
      if (a.reference && a.reference === b.reference && a.payload === b.payload) {
        if (a.grade) reviews.same++;
      } else {
        if (a.grade) reviews[a.reference ? "conflictingFirst" : "uncertainFirst"]++;
        if (b.grade) reviews[b.reference ? "conflictingSecond" : "uncertainSecond"]++;
        if (b.card) collisions.add(b.card.note.id);
      }
      a = left.next().value;
      b = right.next().value;
    }
  }
  return { reviews, collisions };
}
