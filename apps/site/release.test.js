import assert from "node:assert/strict";
import test from "node:test";
import release, { latestInstaller } from "./api/release.js";

const asset = { name: "Orbit-macOS-arm64.dmg", state: "uploaded", size: 123 };
const stable = { tag_name: "v0.1.0", assets: [asset] };
const invalid = [
  { ...stable, tag_name: "v1.0.0", draft: true },
  { ...stable, tag_name: "v2.0.0", prerelease: true },
  { ...stable, tag_name: "../../other" },
  { ...stable, assets: [] },
  { ...stable, assets: [{ ...asset, name: "Orbit-macOS-x64.dmg" }] },
  { ...stable, assets: [{ ...asset, size: 0 }] },
  { ...stable, assets: [{ ...asset, state: "open" }] },
];
test("links the first published Apple silicon installer and corresponding notes", async () => {
  const result = await latestInstaller(() =>
    Response.json([...invalid, stable, { ...stable, tag_name: "v0.0.1" }]),
  );
  assert.deepEqual(result, {
    tag: "v0.1.0",
    notes: "https://github.com/suneettipirneni/orbit/releases/tag/v0.1.0",
    url: "https://github.com/suneettipirneni/orbit/releases/download/v0.1.0/Orbit-macOS-arm64.dmg",
  });
});
test("looks beyond a page of incompatible releases", async () => {
  const result = await latestInstaller((url) =>
    Response.json(url.endsWith("page=1") ? Array(30).fill(invalid[3]) : [stable]),
  );
  assert.equal(result.tag, stable.tag_name);
});
test("distinguishes a missing installer from a GitHub failure", async () => {
  assert.equal(await latestInstaller(() => Response.json(invalid)), null);
  await assert.rejects(
    latestInstaller(() => new Response("", { status: 403 })),
    /403/,
  );
});

test("only a usable installer is cached, and upstream failures stay retryable", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const [reply, status, cacheable] of [
    [Response.json([stable]), 200, true],
    [Response.json(invalid), 200, false],
    [new Response(null, { status: 503 }), 503, false],
  ]) {
    const request = t.mock.method(globalThis, "fetch", async () => reply);
    const headers = new Headers();
    const response = {
      statusCode: 200,
      setHeader: headers.set.bind(headers),
      end(body) {
        this.body = JSON.parse(body);
      },
    };
    await release({}, response);
    request.mock.restore();
    assert.equal(response.statusCode, status);
    assert.equal(headers.get("Content-Type"), "application/json");
    assert.equal(
      headers.get("Cache-Control"),
      cacheable ? "public, max-age=0, s-maxage=120, stale-while-revalidate=60" : "no-store",
    );
    if (cacheable) assert.equal(response.body.tag, stable.tag_name);
    else assert.equal(response.body, null);
  }
});
