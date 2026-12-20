import type { Page } from "playwright-core";

/** Keep the fixture's saved search, decks and tags together in the virtual
 * viewport. Expanding every date, flag and template can unmount a drag target. */
export async function expandSidebar(page: Page) {
  const tree = page.getByRole("tree", { name: "Browser sources" });
  await tree.waitFor();
  const unrelated =
    ':is([aria-label="Note types"],[aria-label="Today"],[aria-label="Card state"],[aria-label="Flags"])';
  const item = '[role="treeitem"]';
  for (let i = 0; i < 100; i++) {
    const expanded = tree.locator(item + '[aria-expanded="true"]' + unrelated).first();
    if (await expanded.count()) {
      await expanded.press("ArrowLeft");
      continue;
    }
    const collapsed = tree.locator(item + '[aria-expanded="false"]:not(' + unrelated + ")").first();
    if (!(await collapsed.count())) return;
    await collapsed.press("ArrowRight");
  }
  throw new Error("Sidebar expansion did not settle.");
}
