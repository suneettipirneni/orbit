import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import { python } from "../../collection/test/legacy-engine.ts";
import { applyFieldFilters, hasClozeNumber } from "../src/node/template/filters.ts";

interface FilterCase {
  /** Conditions applied to the visible results. */
  filters: string[];
  /** Value associated with this filter case. */
  value: string;
  /** Zero-based position in Anki's stored order. */
  ordinal?: number;
}

test("export filters match Anki's full render on both card faces", () => {
  const cases: FilterCase[] = [];
  function add(value: string, ...sets: string[][]) {
    for (const filters of sets) cases.push({ value, filters });
  }
  add(
    "<script>remove</script>魚 &amp; &nbsp; &#x1F319; <b>字</b>",
    ["text"],
    ["text", "addon"],
    ["addon", "text"],
    ["TEXT"],
    [""],
    ["hint"],
    ["type"],
    ["type", "nc"],
    ["type", "cloze"],
    ["type", "cloze", "text"],
    ["text", "type"],
    ["type-nc"],
    ["type-cloze"],
    ["tts ja_JP voices=Oto speed=1.1"],
    ["text", "tts ja_JP"],
    ["addon", "hint", "text"],
  );
  add("&amp; &bogus; &copy;", ["text"]);
  add(" \u0085　", ["hint"]);
  add("学[まな]ぶ&nbsp; kanji[kana] term[sound:a.mp3]", ["furigana"], ["kanji"], ["kana"]);
  add(
    "<b>音[おと]</b>[sound:声.wav] 複[ふ\rく] 詞[こ\u2028とば]",
    ["furigana"],
    ["kanji"],
    ["kana"],
  );
  const passages = [
    "{{c1::Mercury}} … {{c2::Venus::planet}} and {{c1::Earth::hint}}",
    "{{c2,1,1,003::outer {{c1::inner::in}} tail::outer hint}}",
    "plain }} {{C1::case}} {{c65536::overflow}} {{c1,,0::{{c3::x}}}} {{c1::unfinished",
    "{{c1::}}{{c1::::}}{{c1::x::<b>hint</b>}}",
    "{{c1::éĀ＄<div> &\"'\t\n🚀}}{{c1::second}}",
    String.raw`\[\frac{ {{c1::a<b>+z</b>::x}} }{ {{c2::b}} }\] \({{c1::C}}\)`,
    "{{c1::image-occlusion:rect:left=10:top=0:angle=0:width=0:height=1:fill=blue:oi=1}}",
    String.raw`{{c1,0::image-occlusion:text:left=0:text=\:lo\\l\::scale=1:fs=16}}{{c2::image-occlusion:ellipse:rx=2:ry=3}}`,
    "{{c2::image-occlusion:polygon:points=0,0  invalid 1,5}}{{c1::image-occlusion:unknown:fs=9}}",
    "{{c1::image-occlusion:rect:width=:oi=1:bad}}",
    "{{c1::image-occlusion:missing-colon}}",
    "pre" + "{{c1::".repeat(11) + "deep" + "}}".repeat(11),
  ];
  for (const value of passages) {
    for (const ordinal of [0, 1, 2]) {
      for (const filters of [["cloze"], ["cloze-only"], ["text", "cloze"], ["cloze", "text"]])
        cases.push({ value, ordinal, filters });
    }
  }
  const result = execFileSync(
    python,
    [join(import.meta.dirname, "fixtures/template-filter-oracle.py")],
    {
      input: JSON.stringify(cases),
      encoding: "utf8",
      maxBuffer: 16 * 1024 ** 2,
    },
  );
  const expected: [string, string][] = JSON.parse(result);
  for (const [index, spec] of cases.entries()) {
    for (const [sideIndex, side] of (["question", "answer"] as const).entries()) {
      assert.equal(
        applyFieldFilters("Front", spec.value, spec.filters, {
          ordinal: spec.ordinal ?? 0,
          side,
          isCloze: false,
        }),
        expected[index][sideIndex],
        JSON.stringify({ ...spec, side }),
      );
    }
  }
});

test("cloze availability follows nested, closed, in-range ordinal groups", () => {
  const text = "{{c1,4::a {{c2::b}}}} {{c0::mask}} {{c3::unclosed";
  for (const number of [1, 2, 4]) assert.equal(hasClozeNumber(text, number), true);
  for (const number of [0, 3, 5]) assert.equal(hasClozeNumber(text, number), false);
  assert.equal(hasClozeNumber("{{c65536,5::x}}", 5), true);
  assert.equal(hasClozeNumber("{{C5::x}} {{c65536::x}}", 5), false);
});
