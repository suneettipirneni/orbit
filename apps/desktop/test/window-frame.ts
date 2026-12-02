import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyWindowFrame(
  page: Page,
  surface: "library" | "preview" | "review-info" = "library",
) {
  if (process.platform !== "darwin") return;
  await page.waitForFunction(() => document.documentElement.hasAttribute("data-window-controls"));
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
    assert.ok(Math.abs(frame.controlY - frame.height / 2) <= 1, JSON.stringify(frame));
    assert.ok(Math.abs(frame.titleY - frame.controlY) <= 1, JSON.stringify(frame));
    assert.ok(frame.clearOfTitle && frame.clickable, JSON.stringify(frame));
  }
}
