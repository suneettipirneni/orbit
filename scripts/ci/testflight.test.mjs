import assert from "node:assert/strict";
import test from "node:test";
import { distribute } from "./testflight.mjs";

const build = {
  id: "current",
  attributes: { processingState: "VALID", buildAudienceType: "APP_STORE_ELIGIBLE" },
};
const run = (api) => distribute(api, "0.1.3", "12.1", "Test reviews", async () => {});

test("waits for the exact upload, adds only Orbit External and submits it for review", async () => {
  const results = [[], [{ attributes: { processingState: "PROCESSING" } }], [build]];
  const writes = [];
  await run(async (path, method, data) => {
    if (method) return writes.push([path, method, data]);
    if (path.startsWith("builds?filter%")) {
      const query = new URLSearchParams(path.split("?")[1]);
      assert.equal(query.get("filter[app]"), "6849827165");
      assert.equal(query.get("filter[preReleaseVersion.platform]"), "IOS");
      assert.equal(query.get("filter[preReleaseVersion.version]"), "0.1.3");
      assert.equal(query.get("filter[version]"), "12.1");
      return results.shift();
    }
    if (path === "builds/current/buildBetaDetail")
      return {
        id: "detail",
        attributes: { externalBuildState: "READY_FOR_BETA_SUBMISSION", autoNotifyEnabled: false },
      };
    return [];
  });
  assert.deepEqual(
    writes.map(([path, method]) => [path, method]),
    [
      ["betaBuildLocalizations", "POST"],
      ["buildBetaDetails/detail", "PATCH"],
      ["builds/current/relationships/betaGroups", "POST"],
      ["betaAppReviewSubmissions", "POST"],
    ],
  );
  assert.equal(writes[0][2].attributes.whatsNew, "Test reviews");
  assert.deepEqual(writes[2][2], [
    { type: "betaGroups", id: "5a2ffb5d-672c-499c-a141-c86a47c337d3" },
  ]);
  assert.equal(writes[3][2].relationships.build.data.id, "current");
});

test("preserves existing notes and does not resubmit pending review", async () => {
  await run(async (path, method) => {
    assert.equal(method, undefined);
    if (path.endsWith("buildBetaDetail"))
      return {
        attributes: { externalBuildState: "WAITING_FOR_BETA_REVIEW", autoNotifyEnabled: true },
      };
    if (path.endsWith("betaBuildLocalizations"))
      return [{ attributes: { locale: "en-US", whatsNew: "Existing" } }];
    return [build];
  });
});

test("stops before distribution on invalid, ambiguous or internal-only uploads", async () => {
  for (const result of [
    [{ attributes: { processingState: "INVALID" } }],
    [build, build],
    [{ attributes: { ...build.attributes, buildAudienceType: "INTERNAL_ONLY" } }],
  ]) {
    await assert.rejects(
      run(async () => result),
      /Ineligible|Ambiguous/,
    );
  }
});
