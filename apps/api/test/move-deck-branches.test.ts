import test from "node:test";
import { routeChecks } from "./fixtures/routes.ts";

test("branch move API rejects malformed targets and operation tickets before dispatch", async (t) => {
  const { reject, accept } = await routeChecks(t);
  const valid = { deckIds: [11, 12], parentId: 13 };
  for (const input of [
    null,
    {},
    { deckIds: [1, 0], parentId: null },
    { ...valid, deckIds: [] },
    { ...valid, deckIds: ["11"] },
    { ...valid, deckIds: [-1] },
    { ...valid, deckIds: [1.5] },
    { ...valid, parentId: 0 },
    { ...valid, parentId: "13" },
    { deckIds: [11] },
  ])
    await reject("previewMoveDeckBranches", input);
  await accept("previewMoveDeckBranches", valid);
  await accept("previewMoveDeckBranches", { ...valid, parentId: null });
  for (const command of ["moveDeckBranches", "undoMoveDeckBranches"] as const) {
    for (const ticket of [null, "", "not-a-ticket", "a".repeat(31)])
      await reject(command, { ticket });
    await accept(command, { ticket: "a".repeat(32) });
  }
});
