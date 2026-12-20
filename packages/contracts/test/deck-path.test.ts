import assert from "node:assert/strict";
import test from "node:test";
import {
  deckLeaf,
  hasEmptyDeckPart,
  isSubdeck,
  joinDeckPath,
  nearestDeckEntry,
  normalizeDeckLeaf,
  parentDeckPath,
} from "../src/deck-path.ts";
import {
  coverEditorLabels,
  deckArtChanged,
  defaultDeckArt,
  defaultTone,
  resolveDeckArt,
} from "../src/deck-art.ts";

test("deck paths distinguish whole ancestors from shared prefixes", () => {
  const root = joinDeckPath(undefined, "Bio");
  const child = joinDeckPath(root, "Cell: structure");
  assert.equal(parentDeckPath(root), undefined);
  assert.equal(parentDeckPath(child), root);
  assert.equal(deckLeaf(child), "Cell: structure");
  assert.ok(isSubdeck(child + "::DNA", root));
  assert.ok(!isSubdeck(root, root));
  assert.ok(!isSubdeck("Biology::DNA", root));
  assert.equal(normalizeDeckLeaf(" : Cafe\u0301 : "), "Café");
  for (const path of ["", "::Leaf", "Root::", "Root::  ::Leaf"]) assert.ok(hasEmptyDeckPart(path));
  assert.ok(!hasEmptyDeckPart(child));
});

test("cover inheritance skips missing levels and distinguishes a reset from an unchanged override", () => {
  const saved = defaultDeckArt("iris");
  const parent = defaultDeckArt("rose");
  const covers = new Map([
    ["A", parent],
    ["A::B", saved],
  ]);
  const path = "A::B::C::D";
  assert.equal(nearestDeckEntry(covers, path), saved);
  assert.equal(nearestDeckEntry(covers, parentDeckPath("A::B")), parent);
  assert.equal(nearestDeckEntry(covers, "AB::B"), undefined);
  assert.equal(resolveDeckArt(path, saved, parent), saved);
  assert.equal(resolveDeckArt(path, null, parent), parent);
  assert.deepEqual(resolveDeckArt(path), defaultDeckArt(defaultTone("A")));
  assert.ok(deckArtChanged(null, saved));
  assert.ok(!deckArtChanged({ ...saved }, saved));
  assert.ok(!deckArtChanged(null, undefined));
  assert.deepEqual(coverEditorLabels("A:: "), { title: "New deck", reset: "Use parent cover" });
  assert.deepEqual(coverEditorLabels(" A "), { title: "A", reset: "Restore default cover" });
});
