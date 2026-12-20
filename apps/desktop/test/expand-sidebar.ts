import type { Page } from "playwright-core";

/** Exercise the actual tree disclosure controls without relying on a filter input. */
export async function expandSidebar(page: Page) {
  const tree = page.getByRole("tree", { name: "Browser sources" });
  await tree.waitFor();
  // Expanding every built-in filter pushes the small management fixture
  // past the virtualization threshold. Leave unrelated branches closed
  // so the drag sources and destinations can be mounted together.
  for (let i = 0; i < 100; i++) {
    const collapsed = tree
      .locator('[role="treeitem"][aria-expanded="false"]')
      .filter({ hasNotText: /^(Today|Card state|Flags|Note types)$/ })
      .first();
    if (!(await collapsed.count())) return;
    await collapsed.press("ArrowRight");
  }
  throw new Error("Sidebar expansion did not settle.");
}
