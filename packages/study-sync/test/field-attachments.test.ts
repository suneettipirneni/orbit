import assert from "node:assert/strict";
import test from "node:test";
import { fieldFiles, relinkField } from "../src/field-attachments.ts";

const copy = "recovered-12-1234567890abcdef1234567890abcdef.png";
test("only literal field references change, preserving the original source on both hosts", () => {
  const html = [
    "{{c1::星 🌙}} night sky.png\r\n",
    "<IMG alt='night sky.png' SRC = 'night%20sky.png#view'>",
    '<video src="night sky.png?size=2&amp;id=4"></video>',
    "<object data=night%20sky.png></object>",
    '<!-- [sound:night sky.png] --><script>const x = "[sound:night sky.png]"</script>',
    '<span title="[sound:night sky.png]">[sound:night sky.png]</span>',
    "[sound:night%20sky.png]",
  ];
  assert.deepEqual(fieldFiles(html.join("")).sort(), ["night sky.png", "night%20sky.png"]);
  const result = relinkField(html.join(""), "night sky.png", copy);
  assert.equal(
    result,
    [
      html[0],
      "<IMG alt='night sky.png' SRC = '" + copy + "#view'>",
      '<video src="' + copy + '?size=2&amp;id=4"></video>',
      "<object data=" + copy + "></object>",
      html[4],
      '<span title="[sound:night sky.png]">[sound:' + copy + "]</span>",
      html[6],
    ].join(""),
  );
});

test("ignore remote URLs, traversal, script text and unrelated attributes", () => {
  assert.deepEqual(
    fieldFiles(
      '<img src="https://example.org/logo.png"><img src=..%2Fother><img alt=" src=wrong" data-src=x><style>[sound:test]</style>',
    ),
    [],
  );
  assert.throws(() => relinkField("just text", "missing", copy), /no longer/);
  assert.throws(() => relinkField("<img src=x>", "x", '"><script>'), /Invalid/);
  assert.equal(
    relinkField('<img src="a&amp;b.png">[sound:a&amp;b.png]', "a&b.png", copy),
    '<img src="' + copy + '">[sound:' + copy + "]",
  );
});

test("numeric HTML entities in filenames cannot be mistaken for fragment separators", () => {
  assert.equal(
    relinkField('<img src="night&#32;sky&#x2e;png&#63;size=2#moon">', "night sky.png", copy),
    '<img src="' + copy + '&#63;size=2#moon">',
  );
});
