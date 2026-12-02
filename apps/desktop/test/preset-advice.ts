import assert from "node:assert/strict";
import type { Locator } from "playwright-core";

export async function verifyPresetAdvice(dialog: Locator) {
  const field = (name: string) => dialog.getByRole("textbox", { name, exact: true });
  const tab = (name: string) => dialog.getByRole("tab", { name, exact: true });
  const reset = () => dialog.getByRole("button", { name: "Reset", exact: true }).click();
  await field("Learning steps").fill("2d");
  const graduation = dialog.getByText(/The graduating interval is shorter/);
  await graduation.waitFor();
  const adviceId = await graduation.getAttribute("id");
  assert.ok(
    (await field("Graduating interval").getAttribute("aria-describedby"))?.includes(adviceId!),
  );
  await field("Graduating interval").fill("3");
  await graduation.waitFor({ state: "hidden" });
  await field("Easy interval").fill("2");
  await dialog.getByText(/The Easy interval is shorter/).waitFor();
  await reset();
  await tab("Reviews").click();
  await field("Maximum review interval").fill("179");
  const maximum = dialog.getByText(/A maximum below 180 days/);
  await maximum.waitFor();
  assert.equal(
    await dialog.getByRole("button", { name: "Save changes", exact: true }).isDisabled(),
    false,
  );
  await field("Maximum review interval").fill("180");
  await maximum.waitFor({ state: "hidden" });
  await reset();
  await tab("Timer").click();
  await field("Maximum recorded answer time").fill("601");
  const timer = dialog.getByText(/More than 10 minutes per answer/);
  await timer.waitFor();
  await field("Maximum recorded answer time").fill("600");
  await timer.waitFor({ state: "hidden" });
  await reset();
  await tab("FSRS").click();
  await dialog.getByRole("switch", { name: "Use FSRS", exact: true }).check();
  const retention = field("Preset retention");
  await retention.fill("79");
  await dialog.getByText(/Below 80% retention/).waitFor();
  await retention.fill("80");
  assert.equal(await dialog.getByText(/Below 80% retention/).count(), 0);
  await retention.fill("96");
  await dialog.getByText(/Above 95% retention/).waitFor();
  await retention.fill("95");
  assert.equal(await dialog.getByText(/Above 95% retention/).count(), 0);
  await dialog.getByRole("button", { name: "Estimate workload", exact: true }).click();
  await dialog.getByText(/Estimated .* workload at 95% versus 90% retention/).waitFor();
  await retention.fill("90");
  await dialog.getByText(/Estimated 1.00× workload at 90% versus 90% retention/).waitFor();
  const override = field("This deck only");
  await override.fill("88");
  await dialog.getByText(/Estimated .* workload at 88% versus 90% retention/).waitFor();
  await override.fill("");
  await tab("Learning").click();
  await field("Learning steps").fill("1d");
  const fsrs = dialog.getByText(/With FSRS, keep steps shorter/);
  await fsrs.waitFor();
  await field("Learning steps").fill("23h");
  await fsrs.waitFor({ state: "hidden" });
  await field("Learning steps").fill("invalid");
  assert.equal(await fsrs.count(), 0);
  await reset();
  console.log(
    "Preset advice updates at scheduling boundaries, describes its fields and does not block valid settings.",
  );
}
