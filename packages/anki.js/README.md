# @orbit/anki.js

Use `/react` for card components and `/types` for shared types in browser code. The root entry loads the native engine. Node callers can use `/node` for collections and transfers, `/node/template` for template rendering, `/node/field-text` for HTML conversion, `/node/snapshot` for snapshots and `/maintenance` for maintenance tasks.

## Native collection engine

`@orbit/anki.js` loads Anki 26.09.4's Rust collection engine through Node-API. Each open collection supports synchronous and background RPCs on the same backend. The higher-level `@orbit/anki.js/node` SDK adds card rendering and package transfers.

```ts
import { openCollection } from "@orbit/anki.js";

using collection = openCollection("./collection.anki2", { create: true });
const decks = collection.invoke<{ entries: { id: string; name: string }[] }>("GetDeckNames", {
  includeFiltered: true,
});
```

`invoke` takes a backend RPC name and a protobuf JSON object. Responses use lower camel case, named enums, decimal strings for 64-bit fields, and base64 for bytes. Backend exceptions expose the localized message and an `ANKI_` code. `invokeRaw` takes encoded protobuf bytes and returns a Buffer. Method names, requests, and responses come from the pinned [upstream schemas](https://github.com/ankitects/anki/tree/26.09.4/proto/anki).

Use `invokeAsync(method, input)` for operations such as `SyncCollection` or `FullUploadOrDownload`. A native worker performs the RPC while the JavaScript event loop remains available. Call `invoke("LatestProgress")`, `invoke("MediaSyncStatus")` or `invoke("AbortSync")` on the same owner while it runs. Await completion before making synchronous calls that need the collection lock. Closing the owner throws while a background call is pending. Anki runs media sync separately, so use `MediaSyncStatus` to check its completion.

`query(sql, args)` reads rows on the owner's SQLite connection. Use backend RPCs for collection changes so the scheduler, undo history, and synchronization metadata stay consistent. Set `allowSnapshotReaders: true` when an independent read-only connection needs access to committed WAL data. Close the owner with `close()` or `using`.

Build with Node 24+, Cargo, a native C/C++ toolchain, `protoc`, `curl`, and `tar`. Upstream pins Rust 1.97.1. The first build verifies SHA-256 digests for Anki and its translation resources, then uses the Rust core's Cargo lockfile. Subsequent builds reuse the source and Cargo caches.

```sh
pnpm exec turbo run build --filter=@orbit/anki.js
pnpm --filter @orbit/anki.js test
```

The desktop bundle includes this wrapper and the binary exported by [`@orbit/anki-core`](../anki-core/README.md).

## Render a saved card for text export

`renderExportCard` from `@orbit/anki.js/node/template` evaluates a saved card’s templates in TypeScript. Pass the note’s named fields, tags, deck, template, card ID, flags and zero-based card ordinal. The result contains the rendered question and answer before TSV quoting or HTML removal. Orbit uses this for **Cards as text**. Pass the active language (for example `pt-PT`) to localize blank-card warnings and template errors. The Node package bundles the `card_template_rendering` Fluent catalogs from Anki 26.09.4 and uses its regional selection and English fallback. Callers can supply a custom catalog with `createExportRenderDiagnostics`.

## Inspect a package in Node

`inspectAnkiPackage(path)` reads an APKG or COLPKG in Node 24 without starting Python or opening a profile. It returns `counts` for decks, notes, cards and graded reviews, the number of numbered media entries, and the package version (1, 2 or 3). It streams the SQLite payload to a private temporary directory, counts it read-only, then removes it. Media payloads stay in the archive. Pass `{ maxDatabaseBytes }` to change the default 4 GiB limit on unpacked database size.

```ts
import { inspectAnkiPackage } from "@orbit/anki.js/node";

const { counts, mediaFiles } = await inspectAnkiPackage("./astronomy.apkg");
console.log(counts.notes, counts.cards, mediaFiles);
```

## Write and unpack whole-collection backups

The Node package codec uses SQLite, ZIP and Zstandard directly. It handles Anki archive versions 1–3 on input, writes version 3 by default, and writes version 2 with `legacy: true`. Legacy export converts Anki’s current schema 18 to schema 11, including note types, templates, decks, scheduling presets, tags and collection preferences. Existing schema 11 databases can also be exported directly. Legacy export of intermediate schemas 12–17 requires first opening the collection in Anki to upgrade it. Use Node 24.12 or newer for schema conversion.

```ts
import { writeCollectionPackage, unpackCollectionPackage } from "@orbit/anki.js/node";

await writeCollectionPackage({
  databasePath: "/profiles/Ada/collection.anki2",
  mediaDirectory: "/profiles/Ada/collection.media",
  outputPath: "/backups/ada.colpkg",
});

const restored = await unpackCollectionPackage({
  packagePath: "/backups/ada.colpkg",
  outputDirectory: "/restore/ada",
  markSchemaModified: true,
});
console.log(restored.databasePath, restored.mediaDirectory, restored.counts);
```

Use a new output filename and a new restore directory. For a database held under an exclusive lock, supply an async `createSnapshot(destination)` callback in place of `databasePath`. The owner must write and close an independent SQLite file at that new path. The package writer owns that copy and may convert its schema. For modern full-collection archives, a Node worker vacuums it into a new on-disk SQLite file using Anki’s Unicode name collation. Omit `mediaDirectory` for a database-only backup. Import verifies checksums in modern manifests, validates media filenames, checks core database tables, and bounds expanded database and media sizes. Defaults are 4 GiB for the database and 32 GiB for combined media. Files from the archive are staged together for the profile owner to install or discard. Pass `markSchemaModified` when replacing a synced collection.

The bundled `upgrade-notice.anki2.gz` is the generic one-note fallback generated by Anki 26.09.4 for clients that predate the real archive payload. To regenerate it, run the package’s `test/fixtures/collection-packages.py` in an empty temporary directory using the pinned development environment, extract `collection.anki2` from the produced `modern.colpkg`, and gzip that entry. [Anki package source](https://github.com/ankitects/anki/tree/26.09.4/rslib/src/import_export/package) · [Upstream license](https://github.com/ankitects/anki/blob/26.09.4/LICENSE)

## Read and write in Node

For a preview before export, use `prepareDeckPackage` from `@orbit/anki.js/node` with a temporary database output path. Review the referenced files with `mediaNames()`, then call `write(destination, mediaDirectory)` on the same selection. The caller owns cleanup of the temporary database.

For a shareable deck, call `writeDeckPackage` from `@orbit/anki.js/node` with a closed collection or a consistent snapshot. It writes modern and legacy APKG archives in Node and includes referenced media when given a media directory.

```ts
import { writeDeckPackage } from "@orbit/anki.js/node";

await writeDeckPackage({
  databasePath: "./study-snapshot.anki2",
  mediaDirectory: "./collection.media",
  outputPath: "./selected.apkg",
  selection: { mode: "cards", ids: selectedCardIds },
});
```

Selecting a card includes its note and sibling cards. For a whole deck branch, pass `deckId`. With neither scope, the writer exports all notes. Scheduling history is opt-in via `withScheduling`. Deck presets are included by default. The output filename must be new.

### Read a Mnemosyne database

`prepareMnemosyneImport({ databasePath, outputPath, deckId })` from `@orbit/anki.js/node` writes Anki foreign-data JSON and returns the note count. It reads a consistent SQLite snapshot on a worker thread, including committed WAL changes. Supply a new JSON filename. Orbit imports this file into the selected deck after confirmation.

### Live collections

Use Node 24.12 or newer. Run `pnpm build` from the workspace to build the native collection binding and prepare the static reviewer assets. The renderer build extracts the CSS, scripts and fonts it needs from the SHA-256-pinned Anki 26.09.4 distribution. For an offline build, set `ORBIT_ANKI_REVIEWER_WHEEL` to that release’s wheel file. Packaged apps use the resulting `dist/reviewer` directory offline.

```ts
import { openAnkiCollection } from "@orbit/anki.js/node";

const collection = await openAnkiCollection("./study.anki2", { create: true });
try {
  const deckId = await collection.createDeck("Astronomy");
  const basic = (await collection.noteTypes()).find((type) => type.name === "Basic")!;
  const note = await collection.addNote({
    deckId,
    noteTypeId: basic.id,
    tags: ["planets"],
    fields: { Front: "Which planet is closest to the Sun?", Back: "Mercury" },
  });
  await collection.updateNote(note.id, { tags: ["solar-system"] });
  const [cardId] = await collection.findCards("deck:Astronomy tag:solar-system");
  const front = await collection.renderCard(cardId, "question");
  await collection.exportPackage("./astronomy.apkg", { deckId });
} finally {
  await collection.close();
}
```

The API also exposes `decks`, `noteTypes`, `getNote`, `findNotes`, `createNoteType`, `updateTemplates`, `previewNote`, `writeMedia`, `readMedia` and `importPackage`. `updateNote` preserves unspecified fields and the note GUID. `updateTemplates` edits CSS or a template by ordinal and preserves other note-type settings. `previewNote` accepts an unsaved draft and card ordinal. `writeMedia` returns the filename chosen by Anki when resolving collisions.

On an open collection, `exportPackage("./backup.colpkg")` exports all decks, scheduling and presets. Both collection and deck exports return the number of notes written and include media by default. Pass `withScheduling: true` on export and import to transfer scheduling information. Each export publishes a completed archive and requires `overwrite: true` to replace an existing file. Use one collection owner per database. Call `close()` before reopening the same file.

When importing a shared deck revision, `updateNotes` and `updateNoteTypes` independently accept `"ifNewer"` (default), `"always"`, or `"never"`. For example, `importPackage(path, { updateNotes: "never", updateNoteTypes: "ifNewer" })` preserves existing note wording while accepting newer templates. Set `mergeNoteTypes: true` to let Anki reconcile schema changes such as an added reverse template. By default, incompatible notes count toward `conflicts` in the import report.

## Show a card in React

Start the read-only frame server for the open profile. The parent origin is the exact origin of the app that embeds the iframe.

```ts
import { startCardFrameServer } from "@orbit/anki.js/node";

const frames = await startCardFrameServer({
  mediaDirectory: collection.mediaDirectory,
  ankiAssetsDirectory: collection.ankiAssetsDirectory,
  parentOrigin: workspaceOrigin,
});
```

Include `frames.origin` in the workspace’s `frame-src` CSP directive. Send `frames.frameUrl` and one rendered face to the React window over the host’s authenticated API. Close the frame server when that profile closes. Use `col.renderCard(cardId, side, { typedAnswer })` for a saved card and `col.previewNote(draft, side, { ordinal, typedAnswer })` for unsaved note content.

```tsx
import { useRef } from "react";
import { AnkiCard, type AnkiCardHandle, type RenderedFace } from "@orbit/anki.js/react";

function ReviewSurface({
  face,
  frameUrl,
  reveal,
  rate,
}: {
  face: RenderedFace;
  frameUrl: string;
  reveal: (typedAnswer: string) => void;
  rate: (rating: 1 | 2 | 3 | 4) => void;
}) {
  const viewer = useRef<AnkiCardHandle>(null);
  return (
    <>
      <AnkiCard
        ref={viewer}
        face={face}
        frameUrl={frameUrl}
        style={{ height: "60vh" }}
        onReveal={reveal}
        onRate={rate}
      />
      {face.side === "question" && (
        <button onClick={() => viewer.current?.reveal()}>Show answer</button>
      )}
    </>
  );
}
```

On reveal, render the same card with `collection.renderCard(cardId, "answer", {typedAnswer})`. Grade through the owning scheduler. The component forwards Space/Enter on questions and 1–4 on answers while the frame has focus. Question and answer share a card document. Each new card gets its own script scope.

The default player uses HTML media and Web Speech. `onPlaySequence` lets the desktop host enqueue native AV tags in their original order. `ref.replay()` respects the deck’s question-audio replay setting. Available voices, codecs and automatic playback depend on the host. `onPlaybackError` receives browser playback failures.

## Compatibility

| Area                     | Behavior                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Note and card generation | The official collection applies templates, standard and reversed cards, conditional generation, custom note types and cloze ordinals.                                                                                                                                                                                                                                 |
| Fields                   | Anki resolves FrontSide, special fields, replacements, native filters, field HTML, hints and text stripping.                                                                                                                                                                                                                                                          |
| Typed answers            | Upstream reviewer filters create the input and compare typed text, including cloze answers and combining-character behavior supported by the pinned release.                                                                                                                                                                                                          |
| Layout and scripts       | The card keeps its model CSS, platform and card-ordinal classes, custom HTML/JS, local fonts and collection images. The frame supports night mode through the render option.                                                                                                                                                                                          |
| Math and masks           | The reviewer typesets inline and display math offline with MathJax and draws image-occlusion masks. Stock cards use cached LaTeX images when available. With image generation off, missing `[$]`, `[$$]`, `math` and `displaymath` formulas fall back to MathJax. Generating LaTeX images requires a local TeX installation.                                          |
| AV                       | Side-indexed sound and TTS references retain their source side. The matching play buttons, autoplay setting and replay order are preserved.                                                                                                                                                                                                                           |
| Isolation                | Card scripts execute in an opaque-origin sandbox. Local media uses a per-profile capability path on a separate GET-only origin. An optional `resourceOrigins` list enables a deck’s specific HTTPS resource origins. Custom templates that require unrestricted host storage, privileged desktop bridge commands or arbitrary network access need native integration. |

Third-party desktop add-on hooks require Anki Desktop. The package handles card presentation and file I/O. The active reviewer owns scheduling, sync, editor state and OS integrations.

## Verification

Run `pnpm --filter @orbit/anki.js check` and `pnpm --filter @orbit/anki.js test`. The browser suite uses Playwright Chromium. Set `ORBIT_TEST_CHROME` to a Chromium executable when a Playwright browser is unavailable.

Tests create disposable Anki collections, write real templates/notes/media, compare canonical front/back output, edit templates, reopen the database, export an APKG and import it into a second collection. Chromium exercises local scripts, CSS, hints, MathJax, Unicode media filenames, typed answers, native AV callbacks, decoding a WAV and rendering/revealing a stock occlusion mask. These checks cover the pinned runtime and fixtures. Third-party add-on behavior varies by installation.

Historical packages from the Anki 2.1.49 test suite exercise GUID-based note updates, template revisions, conflicting schemas and media filename collisions. [Fixture provenance and contents](./test/fixtures/anki-2.1.49/README.md)

Format references used in implementation include the official manual and the upstream reviewer source. [Field replacements](https://docs.ankiweb.net/templates/fields.html) · [Card generation](https://docs.ankiweb.net/templates/generation.html) · [Styling and HTML](https://docs.ankiweb.net/templates/styling.html) · [Math and symbols](https://docs.ankiweb.net/math.html) · [Reviewer source](https://github.com/ankitects/anki/blob/26.09.4/qt/aqt/reviewer.py)
