import assert from "node:assert/strict";
import type { Locator } from "playwright-core";

export async function assertNoHorizontalOverflow(container: Locator) {
  const bounds = await container.evaluate((element) => ({
    width: element.clientWidth,
    scroll: element.scrollWidth,
  }));
  assert.ok(bounds.scroll <= bounds.width + 1, JSON.stringify(bounds));
}

export async function assertAlignedControls(first: Locator, second: Locator) {
  const a = await first.boundingBox();
  const b = await second.boundingBox();
  assert.ok(a && b, "Both controls must be visible");
  assert.ok(Math.abs(a.y - b.y) <= 1, `Control tops differ: ${a.y}, ${b.y}`);
  assert.ok(Math.abs(a.height - b.height) <= 1, `Control heights differ: ${a.height}, ${b.height}`);
}

export async function assertInputFitsGroup(input: Locator) {
  const bounds = await input.evaluate((element) => {
    const group = element.closest('[data-slot="input-group"]')!;
    const field = element.getBoundingClientRect();
    const box = group.getBoundingClientRect();
    return { field: field.height, group: box.height };
  });
  assert.ok(bounds.field <= bounds.group, JSON.stringify(bounds));
}
