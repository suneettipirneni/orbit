# Orbit sync follow-ups

## Resolved on next — imported stylesheet dependencies

Reproduced on `e037bcf` in disposable collections. Cleanup offered
`print theme.CSS` for deletion, a competing edit failed to protect the sheet
and its image after restart, and an offline save queued only `_theme.css`.

The [native CSS scanner](../packages/anki-core/native/src/media/css.rs) now
follows local imports once per scan, including cycles. Cleanup reads the files
again at confirmation. Missing sheets can arrive later. If an existing sheet
cannot be read or the scan exceeds its 16 MiB imported text budget, cleanup
stops and saves still archive known references.

The [regression tests](../apps/sync/test/media-template-cleanup.test.ts) cover
the following cases.

- Basic imports `_theme.css`, which imports `url("print%20theme.CSS?v=1")`.
  The second sheet imports the first. Only `paper.png` and `spare.png` appear
  in the preview. Adding `url(paper.png)` to the second sheet invalidates the
  old selection and leaves the image intact. Unreadable CSS also blocks trash.
- A competing stylesheet protects both nested files arriving after restart.
  An intermediate offline edit protects late files until replay.
- An offline save captures both sheets and the image referenced by
  `paper%2Epng?v=2#top`. The test compares the saved bytes with the originals
  after overwriting each live file.

The [milestone tracker](sync-progress.md) tracks functional checks separately from [release readiness](sync-release.md).
