import { readFile } from "node:fs/promises";
import { parentPort, workerData } from "node:worker_threads";
import {
  ConfigurationFiles,
  ImageMagick,
  initializeImageMagick,
  MagickFormat,
  MagickGeometry,
  MagickImageInfo,
  MagickReadSettings,
  ResourceLimits,
} from "@imagemagick/magick-wasm";

const config = ConfigurationFiles.default;
config.policy.data = `<policymap>
  <policy domain="delegate" rights="none" pattern="*" />
  <policy domain="coder" rights="none" pattern="*" />
  <policy domain="coder" rights="read" pattern="{BMP,BMP2,BMP3,GIF,JPEG,WEBP,TIFF,AVIF,HEIC}" />
  <policy domain="coder" rights="read|write" pattern="PNG" />
</policymap>`;
await initializeImageMagick(
  await readFile(new URL(import.meta.resolve("@imagemagick/magick-wasm/magick.wasm"))),
  config,
);
ResourceLimits.memory = 768n * 1024n ** 2n;
ResourceLimits.disk = 0n;
const bytes: Uint8Array = workerData;
function thumbnail() {
  const settings = new MagickReadSettings({ frameIndex: 0, frameCount: 1 });
  const { width, height, format } = MagickImageInfo.create(bytes, settings);
  if (!width || !height || width * height > 64_000_000) return {};
  settings.format = format;
  return ImageMagick.read(bytes, settings, (image) => {
    image.autoOrient();
    image.thumbnail(new MagickGeometry("600x400>"));
    image.strip();
    return image.write(MagickFormat.Png, (png) => ({
      url: "data:image/png;base64," + Buffer.from(png).toString("base64"),
      width,
      height,
    }));
  });
}
let preview;
try {
  preview = thumbnail();
} catch {
  preview = {};
}
parentPort!.postMessage(preview);
