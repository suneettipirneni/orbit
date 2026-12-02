import { openAnkiCollection } from "@orbit/anki-renderer/node";

try {
  const collection = await openAnkiCollection(process.argv[2], { create: true });
  await collection.close();
  // Electron's utility-process parent channel stays referenced after the worker closes.
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
