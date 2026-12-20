import assert from "node:assert/strict";
import test from "node:test";
import { modelMediaReferences } from "../src/node/media-references.ts";

test("only static URL attributes drop query and fragment for archive lookup", () => {
  const names = modelMediaReferences({
    tmpls: [
      {
        qfmt: "<script SRC = \"_helper.js?v=1#ready\"></script><object data='_diagram.svg#layer'></object>",
        afmt: '[sound:_take#1.mp3]<script>new Audio("_take#2.mp3")</script>',
        bqfmt: '<img src="_map-{{#City}}{{City}}{{/City}}.png">',
        bafmt: "<script src=_browser.js#preview></script>",
      },
    ],
  });
  assert.deepEqual(
    [...names],
    [
      "_helper.js",
      "_diagram.svg",
      "_take#1.mp3",
      "_take#2.mp3",
      "_map-{{#City}}{{City}}{{/City}}.png",
      "_browser.js",
    ],
  );
});
