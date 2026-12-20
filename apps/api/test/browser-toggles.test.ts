import test from "node:test";
import { routeChecks } from "./fixtures/routes.ts";

test("browser toggle API rejects invalid targets before mutation", async (t) => {
  const { reject, accept } = await routeChecks(t);
  const valid = { mode: "notes", ids: [11, 12], currentId: 12, action: "flag", flag: 7 };
  for (const input of [
    null,
    {},
    { ...valid, mode: "invalid" },
    { ...valid, ids: [] },
    { ...valid, currentId: 99 },
    { ...valid, ids: [-1], currentId: -1 },
    { ...valid, flag: 0 },
    { ...valid, flag: 8 },
    { ...valid, action: "delete" },
  ])
    await reject("toggleBrowserCards", input, "Choose a current row from the selection.");
  await accept("toggleBrowserCards", valid, { changed: 4 });
  await accept(
    "toggleBrowserCards",
    { mode: "cards", ids: [11, 12], currentId: 11, action: "mark" },
    { changed: 4 },
  );
});
