import type { Page } from "playwright-core";

/** Exercise the actual tree disclosure controls without relying on a filter input. */
export async function expandSidebar(page: Page) {
  const tree = page.getByRole("tree", { name: "Browser sources" });
  await tree.waitFor();
  for (let i = 0; i < 100; i++) {
    const collapsed = tree.locator('[role="treeitem"][aria-expanded="false"]').first();
    if (!(await collapsed.count())) return;
    await collapsed.press("ArrowRight");
  }
  throw new Error("Sidebar expansion did not settle.");
}
