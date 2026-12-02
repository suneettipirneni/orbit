import { join, resolve } from "node:path";
import { root, startWorkspaceEngine } from "@orbit/collection";
import { listen } from "./server.ts";

const engine = startWorkspaceEngine({
  databasePath: join(
    resolve(process.env.ORBIT_WEB_DATA_DIR || join(root, ".orbit-data/web")),
    "collection.anki2",
  ),
  profile: "Web workspace",
  create: true,
});
await engine.ready;
const server = await listen(engine.call, false).catch((error) => {
  engine.close();
  throw error;
});
console.log("Open the local web workspace at " + server.url);
process.once("SIGINT", engine.close);
process.once("SIGTERM", engine.close);
process.exitCode = await engine.closed;
server.close();
