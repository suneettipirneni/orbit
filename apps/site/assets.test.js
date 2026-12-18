import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const asset = (path) => readFile(new URL("./public" + path, import.meta.url));
const html = (await asset("/index.html")).toString();

test("the social card is a public PNG matching its advertised size", async () => {
  const image = html.match(/property="og:image"\s+content="([^"]+)"/)[1];
  const url = new URL(image);
  assert.equal(url.origin, "https://orbit-flashcards.vercel.app");
  assert.ok(html.includes(`name="twitter:image" content="${image}"`));
  const png = await asset(url.pathname);
  assert.equal(png.toString("ascii", 1, 4), "PNG");
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
});

test("tour chapters and the iPhone preview have fast-start MP4s and matching posters", async () => {
  const clips = [...html.matchAll(/href="(\/tour\/[^"]+\.mp4)"/g)];
  assert.ok(clips.length > 0);
  const previews = [...html.matchAll(/src="(\/iphone-[^"]+\.mp4)"/g)];
  assert.equal(previews.length, 1);
  for (const [, path] of [...clips, ...previews]) {
    const video = await asset(path);
    assert.equal(video.toString("ascii", 4, 8), "ftyp", path);
    assert.ok(video.indexOf("moov") > 0 && video.indexOf("moov") < video.indexOf("mdat"), path);
    const poster = await asset(path.replace(/\.mp4$/, ".png"));
    assert.equal(poster.toString("ascii", 1, 4), "PNG", path);
  }
});
