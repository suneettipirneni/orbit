import type { SQLOutputValue } from "node:sqlite";
import { Proto } from "./schema-protobuf.ts";

export type Row = Record<string, SQLOutputValue>;

function config(row: Row, field = "config") {
  const bytes = row[field];
  if (!(bytes instanceof Uint8Array)) throw Error("Invalid collection metadata record.");
  return new Proto(bytes);
}

function identity(row: Row) {
  return { id: row.id, name: row.name, mod: row.mtime_secs, usn: row.usn };
}

export function legacyField(row: Row) {
  const c = config(row);
  return {
    ...c.extras(),
    name: row.name,
    ord: row.ord,
    sticky: c.bool(1),
    rtl: c.bool(2),
    font: c.str(3),
    size: c.n(4),
    description: c.str(5),
    plainText: c.bool(6),
    collapsed: c.bool(7),
    excludeFromSearch: c.bool(8),
    id: c.has(9) ? c.id(9) : null,
    tag: c.has(10) ? c.n(10) : null,
    preventDeletion: c.bool(11),
  };
}

export function legacyTemplate(row: Row) {
  const c = config(row);
  return {
    ...c.extras(),
    name: row.name,
    ord: row.ord,
    qfmt: c.str(1),
    afmt: c.str(2),
    bqfmt: c.str(3),
    bafmt: c.str(4),
    did: c.id(5) > 0n ? c.id(5) : null,
    bfont: c.str(6),
    bsize: c.n(7),
    id: c.has(8) ? c.id(8) : null,
  };
}

export function legacyNotetype(row: Row, fields: unknown[], templates: unknown[]) {
  const c = config(row);
  return {
    ...c.extras(),
    ...identity(row),
    type: c.n(1) === 1 ? 1 : 0,
    sortf: c.n(2),
    css: c.str(3),
    did: c.id(4) || null,
    flds: fields,
    tmpls: templates,
    latexPre: c.str(5),
    latexPost: c.str(6),
    latexsvg: c.bool(7),
    req: c.records(8).map((r) => [r.n(1), ["none", "any", "all"][r.n(2)], r.uints(3)]),
    originalStockKind: c.n(9) || undefined,
    originalId: c.has(10) ? c.id(10) : undefined,
  };
}

export function legacyDeck(row: Row) {
  const c = config(row, "common");
  const kind = config(row, "kind");
  const amount = (field: number) => [c.n(3), c.n(field)];
  const base = {
    ...c.extras(),
    ...identity(row),
    name: String(row.name).replaceAll("\u001f", "::"),
    collapsed: c.bool(1),
    browserCollapsed: c.bool(2),
    newToday: amount(4),
    revToday: amount(5),
    lrnToday: amount(6),
    timeToday: amount(7),
  };
  if (kind.has(1)) {
    const n = kind.records(1)[0];
    const limit = (field: number) => {
      const day = n.records(field)[0];
      return day ? { limit: day.n(1), today: day.n(2) } : null;
    };
    return {
      ...base,
      dyn: 0,
      conf: n.id(1),
      extendNew: n.n(2),
      extendRev: n.n(3),
      desc: n.str(4),
      md: n.bool(5) || undefined,
      reviewLimit: n.has(6) ? n.n(6) : null,
      newLimit: n.has(7) ? n.n(7) : null,
      reviewLimitToday: limit(8),
      newLimitToday: limit(9),
      desiredRetention: n.has(10) ? Math.trunc(Math.fround(Math.fround(n.float(10)) * 100)) : null,
    };
  }
  const f = kind.records(2)[0];
  if (!f) throw Error("Unknown Anki deck kind.");
  const delays = f.floats(3);
  return {
    ...base,
    dyn: 1,
    desc: "",
    resched: f.bool(1),
    terms: f.records(2).map((t) => [t.str(1), t.n(2), t.n(3)]),
    separate: true,
    delays: delays.length ? delays : null,
    previewDelay: f.n(4),
    previewHardSecs: f.n(5),
    previewGoodSecs: f.n(6),
    previewAgainSecs: f.n(7),
  };
}

export function legacyPreset(row: Row) {
  const c = config(row);
  const { new: newExtras, rev: revExtras, lapse: lapseExtras, ...extras } = c.extras();
  const object = (value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    ...extras,
    ...identity(row),
    dyn: false,
    maxTaken: c.n(24),
    autoplay: !c.bool(23),
    timer: c.n(25),
    replayq: !c.bool(26),
    new: {
      ...object(newExtras),
      bury: c.bool(27),
      delays: c.floats(1),
      initialFactor: Math.trunc(Math.fround(Math.fround(c.float(11)) * 1000)),
      ints: [c.n(18), c.n(19), 0],
      order: c.n(20) === 1 ? 0 : 1,
      perDay: c.n(9),
    },
    rev: {
      ...object(revExtras),
      bury: c.bool(28),
      ease4: c.float(12),
      ivlFct: c.float(15),
      maxIvl: c.n(16),
      perDay: c.n(10),
      hardFactor: c.float(13),
    },
    lapse: {
      ...object(lapseExtras),
      delays: c.floats(2),
      leechAction: c.n(21) === 1 ? 1 : 0,
      leechFails: c.n(22),
      minInt: c.n(17),
      mult: c.float(14),
    },
    newMix: c.n(30),
    newPerDayMinimum: c.n(35),
    interdayLearningMix: c.n(31),
    reviewOrder: c.n(33),
    newSortOrder: c.n(32),
    newGatherPriority: c.n(34),
    buryInterdayLearning: c.bool(29),
    fsrsWeights: c.floats(3),
    fsrsParams5: c.floats(5),
    fsrsParams6: c.floats(6),
    desiredRetention: c.float(37),
    ignoreRevlogsBeforeDate: c.str(46),
    easyDaysPercentages: c.floats(4),
    stopTimerOnAnswer: c.bool(38),
    secondsToShowQuestion: c.float(41),
    secondsToShowAnswer: c.float(42),
    questionAction: c.n(36),
    answerAction: c.n(43),
    waitForAudio: c.bool(44),
    sm2Retention: c.float(40),
    weightSearch: c.str(45),
  };
}
