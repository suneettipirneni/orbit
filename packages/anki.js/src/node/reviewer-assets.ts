import { fileURLToPath } from "node:url";

export const ankiAssetsDirectory = fileURLToPath(new URL("../../dist/reviewer/", import.meta.url));
