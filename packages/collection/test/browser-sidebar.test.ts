import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import type { SidebarTerm } from "@orbit/contracts";
import { sidebarCatalog, sidebarSearch } from "../src/native/browser/sidebar.ts";
import { seedSidebar } from "./fixtures/browser-sidebar.ts";

test("browser sources query the registered tag tree, note model ordinals and nonempty fields", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-sidebar-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "profile"));
  const path = join(dir, "profile", "collection.anki2");
  const { fern, moss, quartz, shale } = seedSidebar(path);
  using core = openCollection(path);
  const catalog = sidebarCatalog(core);
  assert.ok(catalog.tags.includes("survey"));
  const type = "Basic (and reversed card)";
  assert.deepEqual(
    catalog.types.find((t) => t.name === type),
    { name: type, templates: ["Card 1", "Card 2"], fields: ["Front", "Back"] },
  );
  function matches(term: SidebarTerm, expected: number[]) {
    const search = sidebarSearch(core, { current: "", term, join: "only", negate: false });
    const ids = core.invoke<{ ids: string[] }>("SearchNotes", { search }).ids.map(Number).sort();
    assert.deepEqual(ids, expected.sort(), search);
  }
  matches({ kind: "field", note: "Basic", value: "Back" }, [moss, fern]);
  matches({ kind: "template", note: type, ordinal: 1 }, [quartz]);
  matches({ kind: "tag", value: "survey::plot_1" }, [moss, shale]);
  matches({ kind: "note", value: type }, [quartz]);
  for (const value of ["added:1", "edited:1", "is:new", "flag:0"])
    matches({ kind: "search", value }, [moss, fern, shale, quartz]);
  for (const value of [
    "rated:1:1",
    "introduced:1",
    "resched:1",
    "rated:1",
    "is:review",
    "is:learn",
    "is:suspended",
    "is:buried",
    "-flag:0",
    "is:due -prop:due=0",
    "prop:due=0",
  ])
    matches({ kind: "search", value }, []);
  matches({ kind: "search", value: "-tag:_*" }, [quartz]);
  assert.throws(() =>
    sidebarSearch(core, {
      current: "(",
      term: { kind: "tag", value: "survey" },
      join: "and",
      negate: false,
    }),
  );
});
