import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyWindowFrame(
  page: Page,
  surface: "library" | "preview" | "review-info" = "library",
) {
  if (process.platform !== "darwin") return;
  await page.waitForFunction(() => document.documentElement.hasAttribute("data-window-controls"));
  if (surface === "library") {
    await page
      .locator('[data-slot="sidebar-gap"]')
      .evaluateAll((gaps) =>
        Promise.all(
          gaps.flatMap((gap) => gap.getAnimations().map((animation) => animation.finished)),
        ),
      );
  }
  const frame = await page.evaluate((surface) => {
    const overlay = (
      navigator as Navigator & {
        windowControlsOverlay: { getTitlebarAreaRect(): DOMRect };
      }
    ).windowControlsOverlay.getTitlebarAreaRect();
    const header = document.querySelector(
      surface === "library" ? ".workspace-path" : "." + surface + "-heading",
    )!;
    const control =
      surface === "library" ? document.querySelector(".rail-toggle")! : header.querySelector("h1")!;
    const controlRect = control.getBoundingClientRect();
    const centerY = (controlRect.top + controlRect.bottom) / 2;
    const title = header
      .querySelector(surface === "library" ? "[data-slot=breadcrumb-page]" : "h1")!
      .getBoundingClientRect();
    return {
      inset: overlay.x,
      height: overlay.height,
      top: header.getBoundingClientRect().top,
      drag: getComputedStyle(header).getPropertyValue("app-region"),
      controlX: controlRect.left,
      controlRight: controlRect.right,
      expanded: control.getAttribute("aria-expanded") === "true",
      canvasX: document.querySelector(".canvas")?.getBoundingClientRect().left,
      // Electron processes drag regions in document order, unlike DOM hit testing.
      followsDragRegions: [header, document.querySelector(".workspace-identity")].every(
        (region) =>
          !region || region.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
      controlY: centerY,
      titleY: (title.top + title.bottom) / 2,
      clearOfTitle: controlRect.right <= title.left,
      clickable: control.contains(
        document.elementFromPoint(controlRect.left + controlRect.width / 2, centerY),
      ),
      buttonRegion:
        surface !== "library" ? "" : getComputedStyle(control).getPropertyValue("app-region"),
    };
  }, surface);
  assert.ok(
    frame.inset > 0 && frame.height > 0 && frame.controlX >= frame.inset,
    JSON.stringify(frame),
  );
  assert.equal(frame.top, 0);
  assert.equal(frame.drag, "drag");
  if (surface === "library") {
    assert.equal(frame.buttonRegion, "no-drag");
    assert.ok(frame.followsDragRegions, "The toggle must exclude both title bar drag regions");
    assert.equal(frame.controlX, frame.inset + 8, "Keep the toggle beside the traffic lights");
    if (frame.expanded) assert.ok(frame.canvasX! >= frame.controlRight, JSON.stringify(frame));
    else assert.equal(frame.canvasX, 0, "The collapsed sidebar must leave no divider or rail");
    assert.ok(Math.abs(frame.controlY - frame.height / 2) <= 1, JSON.stringify(frame));
    assert.ok(Math.abs(frame.titleY - frame.controlY) <= 1, JSON.stringify(frame));
    assert.ok(frame.clearOfTitle && frame.clickable, JSON.stringify(frame));
  }
}

export async function verifySidebarMaterial(
  page: Page,
  panel?: ".inline-detail" | ".browser-inline-editor",
) {
  if (process.platform !== "darwin") return;
  if (panel) await page.locator(panel).waitFor();
  const session = await page.context().newCDPSession(page);
  try {
    for (const [name, value] of [
      ["prefers-reduced-transparency", "no-preference"],
      ["prefers-reduced-transparency", "reduce"],
      ["prefers-contrast", "more"],
    ]) {
      await session.send("Emulation.setEmulatedMedia", { features: [{ name, value }] });
      const layers = await page.evaluate((panel) => {
        const alpha = (element: Element) => {
          const color = getComputedStyle(element).backgroundColor;
          const ctx = document.createElement("canvas").getContext("2d")!;
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          return ctx.getImageData(0, 0, 1, 1).data[3];
        };
        const inspector = panel && document.querySelector(panel);
        const backing = [];
        for (let node = inspector?.parentElement; node; node = node.parentElement) {
          backing.push(alpha(node));
        }
        const content = inspector?.parentElement?.querySelector(
          ":scope > :is(.content, .library-column, .browser-workspace)",
        );
        const canvas = document.querySelector(".canvas")!;
        const toolbar = Array.from(
          document.querySelectorAll(".browser-controls, .workspace-path"),
        ).find((el) => el.getBoundingClientRect().height > 0)!;
        const columns = toolbar.parentElement!.querySelector(
          ".browser-controls + .table-scroll thead th",
        );
        return {
          gap: columns
            ? columns.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom
            : 0,
          toolbar: alpha(toolbar),
          filter: getComputedStyle(toolbar).backdropFilter,
          base: ["html", "body", "#root", ".workspace"].map((selector) =>
            alpha(document.querySelector(selector)!),
          ),
          appearance: document.documentElement.dataset.appearance,
          sidebar: alpha(document.querySelector('[data-slot="sidebar-inner"]')!),
          content: content && alpha(content),
          canvas: alpha(canvas),
          backing,
          inspector: inspector && alpha(inspector),
          contrast: matchMedia("(prefers-contrast: no-preference)").matches,
        };
      }, panel);
      assert.ok(Math.abs(layers.gap) <= 1, "Column headers must meet the browser toolbar");
      if (!panel) assert.equal(layers.canvas, 255);
      if (value === "no-preference" && layers.contrast) {
        assert.deepEqual(layers.base, [0, 0, 0, 0]);
        assert.ok(layers.sidebar > 0 && layers.sidebar < 255);
        assert.equal(layers.sidebar > 128, layers.appearance !== "system");
        assert.ok(layers.toolbar > 0 && layers.toolbar < 255);
        assert.match(layers.filter, /blur\(/);
        if (panel) {
          assert.equal(layers.content, 255);
          assert.equal(layers.inspector, layers.sidebar);
          assert.ok(
            layers.backing.every((alpha) => alpha === 0),
            "No opaque layer should mask native vibrancy",
          );
        }
      } else {
        assert.equal(layers.canvas, 255);
        assert.equal(layers.sidebar, 255);
        assert.equal(layers.toolbar, 255);
        assert.equal(layers.filter, "none");
        if (panel) assert.equal(layers.inspector, 255);
      }
    }
  } finally {
    await session.detach();
  }
}
