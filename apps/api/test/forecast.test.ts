import test from "node:test";
import { routeChecks } from "./fixtures/routes.ts";

test("forecast API validates scope, preference and inclusive bounds before dispatch", async (t) => {
  const { reject, accept } = await routeChecks(t);
  for (const input of [
    null,
    {},
    { search: 1 },
    { search: "", lower: 0, upper: -1 },
    { search: "", lower: 0.5, upper: 1 },
    { search: "", lower: 0, upper: 1e20 },
  ])
    await reject("forecastCardSearch", input);
  await reject("dueForecast", { search: 1 });
  await reject("statistics", { days: 30, includeForecast: "false" });
  await reject("setForecastBacklog", { show: "true" });
  for (const [command, input] of [
    ["forecastCardSearch", { search: "deck:Default", lower: -7, upper: 0 }],
    ["dueForecast", { search: "" }],
  ] as const)
    await accept(command, input);
});
