import test from "node:test";
import { skipStockAnki } from "./stock-anki.ts";
import { exercise } from "./scheduling/exercise.ts";
import { scenarios } from "./scheduling/seed.ts";

for (const scenario of scenarios) {
  test(
    "stock Anki, Node and ordered review replay agree on " + scenario,
    { skip: skipStockAnki },
    async (t) => {
      await exercise(t, scenario);
    },
  );
}
