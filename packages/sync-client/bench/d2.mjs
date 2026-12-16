// Install D2TS in an isolated directory. It is not an Orbit dependency.
import { createRequire } from "node:module";
import { resolve } from "node:path";
const requireBench = createRequire(resolve(process.env.D2_PREFIX, "package.json"));
const { D2, MultiSet, MessageType, count, filter, map, output } = await import(
  requireBench.resolve("@electric-sql/d2ts")
);

export function counter() {
  const graph = new D2({ initialFrontier: 0 });
  const input = graph.newInput();
  let value = 0;
  let version = 0;
  input.pipe(
    filter((row) => row.queue === 2 && row.due <= 50),
    // Project away the identity. Every matching row contributes one unit
    // to the same aggregate, so count need not retain the card contents.
    map(() => [0, 1]),
    count(),
    output((message) => {
      if (message.type === MessageType.DATA) {
        for (const [[, total], weight] of message.data.collection.getInner())
          value += weight * total;
      }
    }),
  );
  graph.finalize();
  return (changes) => {
    input.sendData(version, new MultiSet(changes));
    input.sendFrontier(++version);
    graph.run();
    return value;
  };
}
