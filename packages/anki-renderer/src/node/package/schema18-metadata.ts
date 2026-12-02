import { Fields, list, Message, object, type Json } from "./schema18-wire.ts";

function identity(value: Json) {
  const fields = new Fields(value);
  const id = BigInt(fields.take("id") as number);
  const name = String(fields.take("name")).normalize("NFC");
  const mod = Number(fields.take("mod") ?? 0);
  const usn = Number(fields.take("usn") ?? 0);
  return { fields, row: [id, name, mod, usn] };
}

export function noteTypeRows(value: Json) {
  const { fields, row } = identity(value);
  const nt = new Message();
  fields.map(nt, { 1: "type", 2: "sortf", 4: "did", 7: "latexsvg", 9: "originalStockKind" });
  fields.map(nt, { 10: "originalId" }, "optional");
  fields.map(nt, { 3: "css", 5: "latexPre", 6: "latexPost" }, "text");
  for (const requirement of list(fields.take("req"))) {
    const [ord, kind, fieldOrds] = list(requirement);
    const req = new Message();
    req.int(1, ord);
    req.int(2, Math.max(0, ["none", "any", "all"].indexOf(String(kind))));
    for (const field of list(fieldOrds)) req.int(3, field, true);
    nt.binary(8, req.bytes());
  }
  const noteFields = list(fields.take("flds")).map((value, i) => {
    const f = new Fields(object(value)),
      msg = new Message();
    const name = String(f.take("name")).normalize("NFC");
    f.skip("ord");
    f.map(msg, {
      1: "sticky",
      2: "rtl",
      4: "size",
      6: "plainText",
      7: "collapsed",
      8: "excludeFromSearch",
      11: "preventDeletion",
    });
    f.map(msg, { 3: "font", 5: "description" }, "text");
    f.map(msg, { 9: "id", 10: "tag" }, "optional");
    msg.extras(f.extra);
    return [row[0], i, name, msg.bytes()];
  });
  const templates = list(fields.take("tmpls")).map((value, i) => {
    const f = new Fields(object(value)),
      msg = new Message();
    const name = String(f.take("name")).normalize("NFC");
    f.skip("ord");
    f.map(msg, { 1: "qfmt", 2: "afmt", 3: "bqfmt", 4: "bafmt", 6: "bfont" }, "text");
    f.map(msg, { 5: "did", 7: "bsize" });
    f.map(msg, { 8: "id" }, "optional");
    msg.extras(f.extra);
    return [row[0], i, name, 0, 0, msg.bytes()];
  });
  nt.extras(fields.extra);
  return { notetype: [...row, nt.bytes()], fields: noteFields, templates };
}

export function deckRow(value: Json) {
  const { fields, row } = identity(value);
  row[1] = String(row[1]).replaceAll("::", "\u001f");
  const common = new Message(),
    inner = new Message(),
    kind = new Message();
  fields.map(common, { 1: "collapsed", 2: "browserCollapsed" });
  const amounts = ["newToday", "revToday", "lrnToday", "timeToday"].map((key) =>
    list(fields.take(key)),
  );
  const day = Math.max(0, ...[0, 1, 3].map((i) => Number(amounts[i][0] ?? 0)));
  common.int(3, day);
  amounts.forEach(([d, n], i) => common.int(4 + i, i === 3 || Number(d) === day ? n : 0));
  if (fields.take("dyn")) {
    fields.skip("md", "desc", "separate");
    fields.map(inner, {
      1: "resched",
      4: "previewDelay",
      5: "previewHardSecs",
      6: "previewGoodSecs",
      7: "previewAgainSecs",
    });
    inner.floats(3, fields.take("delays"));
    for (const term of list(fields.take("terms"))) {
      const [search, limit, order] = list(term),
        msg = new Message();
      msg.text(1, search);
      msg.int(2, Math.max(Number(limit), 0));
      msg.int(3, order);
      inner.binary(2, msg.bytes());
    }
    kind.binary(2, inner.bytes());
  } else {
    fields.map(inner, { 1: "conf", 5: "md" });
    inner.int(2, Math.max(0, Number(fields.take("extendNew") ?? 0)));
    inner.int(3, Math.max(0, Number(fields.take("extendRev") ?? 0)));
    inner.text(4, fields.take("desc"));
    fields.map(inner, { 6: "reviewLimit", 7: "newLimit" }, "optional");
    for (const [tag, key] of [
      [8, "reviewLimitToday"],
      [9, "newLimitToday"],
    ] as const) {
      const v = fields.take(key);
      if (v == null) continue;
      const msg = new Message();
      msg.int(1, object(v).limit);
      msg.int(2, object(v).today);
      inner.binary(tag, msg.bytes());
    }
    const retention = fields.take("desiredRetention");
    if (retention != null) inner.float(10, Number(retention) / 100, true);
    kind.binary(1, inner.bytes());
  }
  common.extras(fields.extra);
  return [...row, common.bytes(), kind.bytes()];
}

export function presetRow(value: Json) {
  const { fields, row } = identity(value);
  const config = new Message();
  fields.skip("dyn");
  const fresh = new Fields(object(fields.take("new")));
  const review = new Fields(object(fields.take("rev")));
  const lapse = new Fields(object(fields.take("lapse")));
  fresh.map(config, { 1: "delays" }, "floats");
  lapse.map(config, { 2: "delays" }, "floats");
  fields.map(
    config,
    { 3: "fsrsWeights", 4: "easyDaysPercentages", 5: "fsrsParams5", 6: "fsrsParams6" },
    "floats",
  );
  fresh.map(config, { 9: "perDay", 27: "bury" });
  review.map(config, { 10: "perDay", 16: "maxIvl", 28: "bury" });
  const ease = Number(fresh.take("initialFactor") ?? 2500) / 1000;
  config.float(11, ease <= 1.3 ? 2.5 : ease);
  review.map(config, { 12: "ease4", 13: "hardFactor", 15: "ivlFct" }, "float");
  lapse.map(config, { 14: "mult" }, "float");
  lapse.map(config, { 17: "minInt", 21: "leechAction", 22: "leechFails" });
  const intervals = list(fresh.take("ints"));
  config.int(18, intervals[0] ?? 1);
  config.int(19, intervals[1] ?? 4);
  config.int(20, Number(fresh.take("order")) === 0);
  config.int(23, !fields.take("autoplay"));
  config.int(24, Math.max(0, Number(fields.take("maxTaken") ?? 60)));
  config.int(25, Boolean(fields.take("timer")));
  config.int(26, !fields.take("replayq"));
  fields.map(config, {
    29: "buryInterdayLearning",
    30: "newMix",
    31: "interdayLearningMix",
    32: "newSortOrder",
    33: "reviewOrder",
    34: "newGatherPriority",
    35: "newPerDayMinimum",
    36: "questionAction",
    38: "stopTimerOnAnswer",
    43: "answerAction",
  });
  config.int(44, fields.take("waitForAudio") ?? true);
  fields.map(
    config,
    {
      37: "desiredRetention",
      40: "sm2Retention",
      41: "secondsToShowQuestion",
      42: "secondsToShowAnswer",
    },
    "float",
  );
  fields.map(config, { 45: "weightSearch", 46: "ignoreRevlogsBeforeDate" }, "text");
  for (const [key, part] of [
    ["new", fresh],
    ["rev", review],
    ["lapse", lapse],
  ] as const)
    if (Object.keys(part.extra).length) fields.extra[key] = part.extra;
  config.extras(fields.extra);
  return [...row, config.bytes()];
}
