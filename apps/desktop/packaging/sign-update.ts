import { createPrivateKey, sign } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { archive, authenticate, digest, manifest, payload } from "../src/updates/release.ts";
import { keyFile } from "../src/updates/install.ts";

const output = join(import.meta.dirname, "../dist");
const file = join(output, archive);
const key = createPrivateKey(process.env.ORBIT_UPDATE_PRIVATE_KEY!);
const publicKey = await readFile(join(output, "Orbit.app/Contents/Resources", keyFile), "utf8");
const { version } = JSON.parse(
  await readFile(join(import.meta.dirname, "../package.json"), "utf8"),
);
const release = { version, size: (await stat(file)).size, sha256: await digest(file) };
const signed = { ...release, signature: sign(null, payload(release), key).toString("base64") };
authenticate(signed, publicKey);
await writeFile(join(output, manifest), JSON.stringify(signed) + "\n");
