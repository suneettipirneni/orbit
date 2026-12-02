import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  ImageMagick,
  initializeImageMagick,
  MagickImage,
  MagickFormat,
  Orientation,
} from "@imagemagick/magick-wasm";
import { root } from "@orbit/collection";
import type { Call, Commands } from "@orbit/contracts";
import { mediaPreviews } from "../src/media-preview/index.ts";

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "orbit-previews-"));
  const context = { directory, collectionId: "initial", profile: "Primary" };
  const call: Call = async (command) => {
    assert.equal(command, "noteMediaContext");
    return { ...context } as Commands[typeof command]["output"];
  };
  const service = mediaPreviews(call);
  t.after(async () => {
    await service.close();
    await rm(directory, { recursive: true, force: true });
  });
  return { directory, service, get: (name: string) => service.get(context.profile, name) };
}

test("raster thumbnails read supported codecs, orient and shrink the first frame", async (t) => {
  const { directory, get } = await fixture(t);
  const png = await readFile(join(root, "apps/desktop/test/fixtures/lunar-phases.png"));
  await initializeImageMagick(
    await readFile(new URL(import.meta.resolve("@imagemagick/magick-wasm/magick.wasm"))),
  );
  for (const format of [
    MagickFormat.Png,
    MagickFormat.Gif,
    MagickFormat.Jpeg,
    MagickFormat.Tiff,
    MagickFormat.Bmp3,
    MagickFormat.WebP,
    MagickFormat.Avif,
  ]) {
    const name = format === MagickFormat.Bmp3 ? "sample.bmp" : "sample." + format.toLowerCase();
    const image = ImageMagick.read(png, (image) =>
      image.write(format, (data) => Buffer.from(data)),
    );
    await writeFile(join(directory, name), image);
    const result = await get(name);
    assert.deepEqual([result.width, result.height], [460, 84], name);
    const preview = Buffer.from(result.url!.split(",")[1], "base64");
    assert.deepEqual([preview.readUInt32BE(16), preview.readUInt32BE(20)], [460, 84]);
  }
  const animated = ImageMagick.readCollection(png, (frames) => {
    const second = MagickImage.create(png);
    second.negate();
    frames.push(second);
    return frames.write(MagickFormat.Gif, (data) => Buffer.from(data));
  });
  await writeFile(join(directory, "animated.gif"), animated);
  const thumbnail = await get("animated.gif");
  const firstFrame = await get("sample.gif");
  const pixels = (url: string) =>
    ImageMagick.read(Buffer.from(url.split(",")[1], "base64"), (image) => image.signature);
  assert.equal(pixels(thumbnail.url!), pixels(firstFrame.url!));
  const portrait = ImageMagick.read(png, (image) => {
    image.resize(920, 168);
    image.orientation = Orientation.RightTop;
    return image.write(MagickFormat.Tiff, (data) => Buffer.from(data));
  });
  await writeFile(join(directory, "portrait.tif"), portrait);
  const oriented = await get("portrait.tif");
  assert.deepEqual([oriented.width, oriented.height], [920, 168]);
  const preview = Buffer.from(oriented.url!.split(",")[1], "base64");
  assert.deepEqual([preview.readUInt32BE(16), preview.readUInt32BE(20)], [73, 400]);
  await writeFile(join(directory, "invalid.jpg"), "not an image");
  assert.deepEqual(await get("invalid.jpg"), {});
});

test("text and SVG previews enforce size, encoding, file and profile boundaries", async (t) => {
  const { directory, get, service } = await fixture(t);
  await writeFile(join(directory, "passage.txt"), "\uFEFF  " + "🌙".repeat(201));
  assert.equal((await get("passage.txt")).excerpt, "🌙".repeat(200));
  await writeFile(join(directory, "binary.txt"), "ab\0cd");
  assert.deepEqual(await get("binary.txt"), {});
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="5" height="3"/>';
  await writeFile(join(directory, "a.svg"), svg);
  assert.deepEqual(await get("a.svg"), {
    url: "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"),
  });
  await writeFile(join(directory, "fake.png"), svg);
  assert.deepEqual(await get("fake.png"), {});
  await writeFile(join(directory, "large.svg"), Buffer.alloc(1024 ** 2 + 1));
  assert.deepEqual(await get("large.svg"), {});
  await symlink(join(directory, "a.svg"), join(directory, "link.svg"));
  for (const name of ["link.svg", "../a.svg", ".file.txt"]) await assert.rejects(get(name));
  await assert.rejects(service.get("Other", "a.svg"), /current profile/);
  let checks = 0;
  const switched = mediaPreviews(async (command) => {
    assert.equal(command, "noteMediaContext");
    return {
      directory,
      collectionId: ++checks <= 2 ? "original" : "reopened",
      profile: "Primary",
    } as Commands[typeof command]["output"];
  });
  t.after(() => switched.close());
  await assert.rejects(switched.get("Primary", "a.svg"), /collection changed/);
});

test("WAV sampling handles unsigned, signed and extensible multichannel PCM and padded chunks", async (t) => {
  const { directory, get } = await fixture(t);
  function chunk(id: string, bytes: Buffer) {
    const header = Buffer.alloc(8);
    header.write(id);
    header.writeUInt32LE(bytes.length, 4);
    return Buffer.concat([header, bytes, Buffer.alloc(bytes.length % 2)]);
  }
  for (const width of [1, 2, 3, 4]) {
    const fmt = Buffer.alloc(width === 3 ? 40 : 16);
    fmt.writeUInt16LE(width === 3 ? 0xfffe : 1);
    fmt.writeUInt16LE(2, 2);
    fmt.writeUInt32LE(8000, 4);
    fmt.writeUInt32LE(8000 * 2 * width, 8);
    fmt.writeUInt16LE(2 * width, 12);
    fmt.writeUInt16LE(width * 8, 14);
    if (width === 3) {
      fmt.writeUInt16LE(22, 16);
      fmt.writeUInt16LE(24, 18);
      Buffer.from("0100000000001000800000aa00389b71", "hex").copy(fmt, 24);
    }
    const audio = Buffer.alloc(4 * width, width === 1 ? 128 : 0);
    if (width === 1) audio[3] = 0;
    else audio.writeIntLE(-100, 3 * width, width);
    const riff = Buffer.concat([
      Buffer.from("WAVE"),
      chunk("JUNK", Buffer.from("x")),
      chunk("fmt ", fmt),
      chunk("data", audio),
    ]);
    const path = join(directory, "note.wav");
    const bytes = chunk("RIFF", riff);
    await writeFile(path, bytes);
    assert.deepEqual(await get("note.wav"), { seconds: 2 / 8000, waveform: [0, 100] });
    await writeFile(path, bytes.subarray(0, -1));
    assert.deepEqual(await get("note.wav"), {});
  }
});
