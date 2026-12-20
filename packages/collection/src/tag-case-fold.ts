import { foldAnkiName } from "@orbit/anki.js/node";

// Orbit historically groups tag paths with Unicode 15.1 full case folding.
// These are the differences from Anki's pinned unicase table.
const overrides: Record<string, string> = {
  "\u0390": "\u03b9\u0308\u0301",
  "\u03b0": "\u03c5\u0308\u0301",
  "\u1f52": "\u03c5\u0313\u0300",
  "\u1f54": "\u03c5\u0313\u0301",
  "\u1f56": "\u03c5\u0313\u0342",
  "\u1fb7": "\u03b1\u0342\u03b9",
  "\u1fc7": "\u03b7\u0342\u03b9",
  "\u1fd2": "\u03b9\u0308\u0300",
  "\u1fd3": "\u03b9\u0308\u0301",
  "\u1fd7": "\u03b9\u0308\u0342",
  "\u1fe2": "\u03c5\u0308\u0300",
  "\u1fe3": "\u03c5\u0308\u0301",
  "\u1fe7": "\u03c5\u0308\u0342",
  "\u1ff7": "\u03c9\u0342\u03b9",
  "\u2c2f": "\u2c5f",
  "\ua7c0": "\ua7c1",
  "\ua7c7": "\ua7c8",
  "\ua7c9": "\ua7ca",
  "\ua7d0": "\ua7d1",
  "\ua7d6": "\ua7d7",
  "\ua7d8": "\ua7d9",
  "\ua7f5": "\ua7f6",
  "\ufb03": "ffi",
  "\ufb04": "ffl",
  "\ud801\udd70": "\ud801\udd97",
  "\ud801\udd71": "\ud801\udd98",
  "\ud801\udd72": "\ud801\udd99",
  "\ud801\udd73": "\ud801\udd9a",
  "\ud801\udd74": "\ud801\udd9b",
  "\ud801\udd75": "\ud801\udd9c",
  "\ud801\udd76": "\ud801\udd9d",
  "\ud801\udd77": "\ud801\udd9e",
  "\ud801\udd78": "\ud801\udd9f",
  "\ud801\udd79": "\ud801\udda0",
  "\ud801\udd7a": "\ud801\udda1",
  "\ud801\udd7c": "\ud801\udda3",
  "\ud801\udd7d": "\ud801\udda4",
  "\ud801\udd7e": "\ud801\udda5",
  "\ud801\udd7f": "\ud801\udda6",
  "\ud801\udd80": "\ud801\udda7",
  "\ud801\udd81": "\ud801\udda8",
  "\ud801\udd82": "\ud801\udda9",
  "\ud801\udd83": "\ud801\uddaa",
  "\ud801\udd84": "\ud801\uddab",
  "\ud801\udd85": "\ud801\uddac",
  "\ud801\udd86": "\ud801\uddad",
  "\ud801\udd87": "\ud801\uddae",
  "\ud801\udd88": "\ud801\uddaf",
  "\ud801\udd89": "\ud801\uddb0",
  "\ud801\udd8a": "\ud801\uddb1",
  "\ud801\udd8c": "\ud801\uddb3",
  "\ud801\udd8d": "\ud801\uddb4",
  "\ud801\udd8e": "\ud801\uddb5",
  "\ud801\udd8f": "\ud801\uddb6",
  "\ud801\udd90": "\ud801\uddb7",
  "\ud801\udd91": "\ud801\uddb8",
  "\ud801\udd92": "\ud801\uddb9",
  "\ud801\udd94": "\ud801\uddbb",
  "\ud801\udd95": "\ud801\uddbc",
};

export function tagCaseFold(value: string) {
  // ASCII folds identically in the pinned table and the JS runtime.
  if (/^\p{ASCII}*$/u.test(value)) return value.toLowerCase();
  let key = "";
  for (const scalar of value) key += overrides[scalar] ?? foldAnkiName(scalar);
  return key;
}
