import config from "../vite.config.ts";
import { build } from "vite";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = await build({
  root,
  configFile: false,
  resolve: config.resolve,
  plugins: config.plugins,
  build: {
    write: false,
    assetsInlineLimit: 300000,
    cssCodeSplit: false,
    rolldownOptions: { input: fileURLToPath(new URL("guide.html", import.meta.url)) },
  },
});
const assets = output[0]?.output ?? output.output;
const js = assets.filter((asset) => asset.type === "chunk");
if (js.length !== 1) throw Error("The offline guide must contain one JavaScript entry.");
const style = assets.find((asset) => asset.fileName.endsWith(".css")).source;
const html =
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orbit · Brand guide</title><style>' +
  style +
  '</style><div id="root"></div><script type="module">' +
  js[0].code.replaceAll(/<\/script/gi, "<\\/script") +
  "</script></html>";
const path =
  process.argv[2] || fileURLToPath(new URL("../../../design/brand-guide.html", import.meta.url));
await writeFile(path, html);
console.log(path);
