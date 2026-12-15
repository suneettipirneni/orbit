// The first file is the proposed starting collection. Reverse the two
// arguments to see the other direction. Neither command contacts a
// relay. Only a second, explicit invocation can create an APKG.
import { resolve } from "node:path";
import { compareLibraries } from "./pairing/compare/preview.ts";

async function main([first, second, ...args]: string[]) {
  let only: number[] | undefined;
  if (args[0] === "--only") {
    const list = args[1] ?? "";
    if (!/^[1-9]\d*(,[1-9]\d*)*$/.test(list))
      throw Error("Use --only ID,ID with positive decimal note IDs.");
    only = list.split(",").map(Number);
    args = args.slice(2);
  }
  const details = args.length === 1 && args[0] === "--ids";
  const exporting = args.length === 3 && args[0] === "--export-unique";
  if (!first || !second || (args.length && !details && !exporting))
    throw Error(
      "Usage: node apps/sync/compare.ts FIRST/collection.anki2 SECOND/collection.anki2 [--only ID,ID] [--ids | --export-unique TOKEN NEW.apkg]",
    );
  const request = exporting ? { token: args[1], output: resolve(args[2]) } : undefined;
  const result = await compareLibraries(resolve(first), resolve(second), request, only);
  console.log(
    JSON.stringify(
      {
        ...result.preview,
        ...(details && (only ? { selectedNoteIds: result.ids } : { eligibleNoteIds: result.ids })),
        archive: result.archive,
      },
      null,
      2,
    ),
  );
}

if (import.meta.main) await main(process.argv.slice(2));
