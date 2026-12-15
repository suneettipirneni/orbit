# Orbit sync follow-ups

These findings are deferred for separate threads. The [milestone tracker](sync-progress.md)
keeps its original acceptance checks.

## Cleanup can list an imported stylesheet as unused

Reproduced locally on `01c916f` with a fresh collection and no relay. Avoid
trashing dependencies of imported stylesheets until this is resolved.

1. Set the Basic note type CSS to `@import "_theme.css";`.
2. Put `@import url("print%20theme.CSS?v=1");` in `_theme.css` in the media directory.
3. Add `print theme.CSS` containing `@import "_theme.css";` and two files named
   `paper.png` and `spare.png`.
4. Run `maintenanceCommands(db).mediaCheck()`. It lists both images **and**
   `print theme.CSS` as unused. Only the images should be eligible.

The [CSS scanner](../packages/anki-core/native/src/media/css.rs) reads the note
type's own CSS. It does not open imported files. Extend the
[template cleanup tests](../apps/sync/test/media-template-cleanup.test.ts)
to cover the cycle above. Change the imported sheet to reference
`url(paper.png)` after preview and verify that confirming the old selection
keeps the image. Also check recovery after a competing stylesheet edit and
whether offline saves preserve nested files. Those cases remain unverified.
