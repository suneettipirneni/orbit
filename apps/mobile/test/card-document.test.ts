import { deepEqual, match, ok } from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { cardDocument, revealOnTap } from "../src/card-document.ts";

test("illustrated answers preserve the diagram, notation and local media subscriptions", () => {
  const answer = 'Velocity<hr id=answer>Δx / Δt<div><img src="plot%201.jpg" /></div>';
  const page = cardDocument(answer, ".card { text-align: center; }", false);
  match(page.html, /<meta charset="utf-8">/);
  ok(page.html.includes(answer));
  deepEqual(page.names, ["plot 1.jpg"]);
  ok(page.keys.has("media:plot%201.jpg"));
  ok(page.keys.has("media:plot 1.jpg"));
  deepEqual(cardDocument("Velocity", "", false).names, []);
});

test("card folders need only local files, including template fonts and literal sound filenames", () => {
  const page = cardDocument(
    '<img src="https://example.org/x.jpg"><img src="..%2Fsecret"><img src="a.png"><img src="a.png">' +
      "[sound:A&amp;B%20.mp3]",
    '@font-face{src:url("_math%20font.ttf")} .card{background:url(../other)}',
    true,
  );
  deepEqual(page.names, ["a.png", "A&B%20.mp3", "_math font.ttf"]);
  match(page.html, /<audio controls src="A%26B%2520.mp3">/);
  match(page.html, /default-src 'none'/);
  match(page.html, /base-uri 'none'/);
  match(page.html, /class="card nightMode"/);
});

test("only static study faces adopt Orbit's reading layout and adaptive hint colors", () => {
  const css = ".card{background:#222;color:white}";
  const prompt = '<span class="cloze">[term]</span>';
  const html = cardDocument(
    '<div data-orbit-study="question">' + prompt + "</div>",
    css,
    true,
  ).html;
  match(html, /align-content: safe center/);
  match(html, /body.card.nightMode/);
  ok(html.includes(prompt));
  ok(!cardDocument(prompt, css, false).html.includes("align-content: safe center"));
});

test("interactive cards reveal only on a short stationary tap outside controls", () => {
  const listeners = new Map<string, (event: object) => void>();
  const messages: string[] = [];
  runInNewContext(revealOnTap, {
    document: {
      addEventListener: (name: string, listener: (event: object) => void) =>
        listeners.set(name, listener),
    },
    window: {
      getSelection: () => ({ isCollapsed: true }),
      ReactNativeWebView: { postMessage: (message: string) => messages.push(message) },
    },
  });
  function pointer(type: string, timeStamp: number, clientY = 0, control = "") {
    listeners.get("pointer" + type)!({
      isPrimary: true,
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY,
      timeStamp,
      target: { closest: (selector: string) => selector.split(",").includes(control) },
    });
  }
  for (const control of ["audio", "a", "button", "summary", "input"]) {
    pointer("down", 0, 0, control);
    pointer("up", 50);
  }
  pointer("down", 0);
  pointer("move", 40, 20);
  pointer("up", 60);
  pointer("down", 0);
  pointer("up", 500);
  pointer("down", 0);
  pointer("cancel", 30);
  pointer("up", 50);
  deepEqual(messages, []);
  pointer("down", 0);
  pointer("up", 100, 3);
  deepEqual(messages, ["reveal"]);
});
