import assert from "node:assert/strict";
import test from "node:test";
import { transferPrompts } from "../src/transfer-prompts.ts";

test("a second question cannot strand a pending confirmation and clear retires its ticket", async () => {
  const prompts = transferPrompts(() => {});
  const question = { title: "Import", message: "Math", action: "Import" };
  const answer = prompts.ask(question);
  const ticket = prompts.current!.ticket;
  assert.throws(() => prompts.ask(question), /already open/);
  prompts.clear();
  assert.equal(await answer, null);
  const next = prompts.ask(question);
  assert.throws(() => prompts.answer({ ticket, accepted: true }), /expired/);
  prompts.clear();
  assert.equal(await next, null);
});
