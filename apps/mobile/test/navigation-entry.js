// Alternate entry for a Release simulator build with a generated collection.
// No app instrumentation is imported by the shipping Expo entry point.
// Capture sizes and timings only. Do not record command arguments or card data.
import "expo-router/entry";
import { router } from "expo-router";
import { File, Paths } from "expo-file-system";
import { study } from "../src/collection";

const calls = [];
const visits = [];
const frames = [];
let route = "startup";
for (const name of [
  "decks",
  "libraryItems",
  "studyTiming",
  "scheduledCounts",
  "reviewDays",
  "readCardPage",
  "openCardSearch",
  "endSearch",
]) {
  const read = study[name];
  study[name] = async (...args) => {
    const start = performance.now();
    const screen = route;
    const result = await read(...args);
    calls.push({ screen, name, start, ms: performance.now() - start, chars: result?.length ?? 0 });
    return result;
  };
}

let last = performance.now();
let measuring = true;
function frame() {
  const now = performance.now();
  frames.push({ route, ms: now - last });
  last = now;
  if (measuring) requestAnimationFrame(frame);
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 500));
async function run() {
  last = performance.now();
  requestAnimationFrame(frame);
  for (let cycle = 0; cycle < 10; cycle++) {
    for (const path of ["/statistics", "/browse", "/library"]) {
      route = path;
      const start = performance.now();
      router.navigate(path);
      const dispatch = performance.now() - start;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const firstFrame = performance.now() - start;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      visits.push({
        cycle,
        path,
        start,
        dispatch,
        firstFrame,
        twoFrames: performance.now() - start,
      });
      await settle();
    }
  }
  measuring = false;
  const report = new File(Paths.document, "orbit-navigation.json");
  report.write(JSON.stringify({ calls, visits, frames }));
}
setTimeout(run, 2500);
