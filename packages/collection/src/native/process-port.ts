import { EventEmitter } from "node:events";
type ParentPort = EventEmitter & { postMessage(value: object): void };
const parent = (process as NodeJS.Process & { parentPort?: ParentPort }).parentPort;
if (!parent && !process.send) throw Error("Start the collection owner through the workspace.");
let closing = false;
process.on("disconnect", () => {
  if (!closing) process.exit(1);
});

export const port = {
  postMessage(value: object) {
    // A cancelled background exchange can settle after the owner disconnects.
    if (closing) return;
    if (parent) parent.postMessage(value);
    else process.send!(value);
  },
  onMessage(listener: (value: any) => void) {
    if (parent) parent.on("message", (event) => listener(event.data));
    else process.on("message", listener);
  },
  close() {
    closing = true;
    if (parent) process.exit(process.exitCode ?? 0);
    else process.disconnect();
  },
};
