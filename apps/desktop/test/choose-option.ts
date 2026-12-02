import type { Locator } from "playwright-core";

export async function chooseOption(trigger: Locator, choice: string | { label: string }) {
  await trigger.click();
  const list = trigger.page().getByRole("listbox").last();
  const option =
    typeof choice === "string"
      ? list
          .locator('[role="option"]')
          .and(list.locator("[data-value=" + JSON.stringify(choice) + "]"))
      : list.getByRole("option", { name: choice.label, exact: true });
  await option.click();
  await list.waitFor({ state: "hidden" });
}
