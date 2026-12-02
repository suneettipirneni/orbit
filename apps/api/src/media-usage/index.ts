import { foldAnkiName, readTemplateMediaUsage } from "@orbit/anki-renderer/node";
import { tmpdir } from "node:os";
import type { Call, Commands, MediaUsage } from "@orbit/contracts";
import { openAttachment } from "../collection-media.ts";
import { deckCounts } from "./deck-counts.ts";
import { noteScanner, type NoteIndex } from "./note-index.ts";

type Selection = Commands["mediaUsageContext"]["input"];
type Source = Commands["mediaUsageContext"]["output"];
type Read = Selection & Source;

function byName(a: string, b: string) {
  return Buffer.compare(Buffer.from(foldAnkiName(a)), Buffer.from(foldAnkiName(b)));
}

export function mediaUsageReader(call: Call) {
  const shutdown = new AbortController();
  const scanner = noteScanner();
  let cache:
    | {
        read: Read;
        index: Promise<NoteIndex>;
        templates?: ReturnType<typeof readTemplateMediaUsage>;
      }
    | undefined;

  async function lookup(read: Read, name: string): Promise<MediaUsage> {
    shutdown.signal.throwIfAborted();
    if (
      !cache ||
      cache.read.collectionId !== read.collectionId ||
      cache.read.profile !== read.profile ||
      cache.read.revision !== read.revision
    ) {
      const index = scanner.scan(read.databasePath);
      cache = { read, index };
      void index.catch(() => {
        if (cache?.index === index) cache = undefined;
      });
    }
    const generation = cache;
    const matches = (await generation.index).get(name) ?? [];
    shutdown.signal.throwIfAborted();
    const notes = matches.map((note) => note.id);
    const tags = [...new Set(matches.flatMap((note) => note.tags))].sort(byName);
    const decks = await deckCounts(read.databasePath, read.missingDeck, notes, shutdown.signal);
    let noteTypes: string[] = [];
    if (name.startsWith("_")) {
      generation.templates ??= readTemplateMediaUsage(read.databasePath, tmpdir()).catch(
        (error) => {
          generation.templates = undefined;
          throw error;
        },
      );
      noteTypes = ((await generation.templates).get(name) ?? []).toSorted(byName);
    }
    return {
      notes: notes.map((id) => (Number.isSafeInteger(Number(id)) ? Number(id) : id)),
      tags,
      decks,
      noteTypes,
      cards: decks.reduce((sum, deck) => sum + deck.cards, 0),
    };
  }
  return {
    async get(profile: string, name: string) {
      shutdown.signal.throwIfAborted();
      if (name.startsWith(".")) throw Error("Invalid collection media filename.");
      const { file, context } = await openAttachment(call, name, profile);
      await file.close();
      const selection = { profile, collectionId: context.collectionId };
      let source = await call("mediaUsageContext", selection);
      for (let attempt = 0; attempt < 2; attempt++) {
        const usage = await lookup({ ...selection, ...source }, name);
        const current = await call("mediaUsageContext", selection);
        if (current.revision === source.revision) return usage;
        source = current;
      }
      throw Error("The collection changed while looking up its media.");
    },
    close() {
      shutdown.abort();
      cache = undefined;
      return scanner.close();
    },
  };
}
