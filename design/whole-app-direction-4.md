# Whole-app redesign · direction 4

Orbit remains a white, sky-blue, Inter desktop workspace. This pass applies a shared hierarchy across collection browsing, editing, studying and maintenance, while retaining stock shared shadcn/Base UI controls.

## Changed compositions

- Library: daily collection context, bounded study worklist, separate upcoming-review surface and full-height deck inspector.
- Browser: Cards/Notes in the workspace header, scope beside the wider search field, nearby filters and columns. Card content, metadata and history remain visible together.
- Editors: tall writing fields with reduced duplicate framing; aligned properties rail and coordinated template/source/preview headings.
- Note types: quieter row identity and field summaries, clearer inspector examples.
- Statistics: shared 22px metric typography, clearer selected measure, compact chart framing and coordinated orange/lime rating hues.
- Settings: category navigation beside a bounded preference sheet.
- Tools: horizontal check categories, one results header, then search and the report.
- Media: direct toolbar and gallery instead of redundant outer containment.
- Backups: unified storage/retention context and consistent selection.
- Sync: connection and account identity lead the screen.
- Import: independently scrolling mapping/preview and settings panes; persistent action footer.
- Review: aligned session identity and queue counts, pill actions and the explicitly requested colorful ratings retained.

Export and other supporting dialogs were re-captured and exercised; their suitable existing compositions were preserved rather than changed merely to increase scope.

## Reference and critique

[Untitled UI application patterns](https://www.untitledui.com/react/application-ui) informed grouping and control hierarchy. [Cloudflare Kumo](https://kumo-ui.com/) informed restrained utility surfaces. User-supplied dense tables, full-height inspectors and dashboard examples remain the principal visual anchors.

A fresh Astra 6 medium critic compared actual screenshots with direction 3. The first pass introduced an unnecessary browser toolbar row and hid review history behind tabs; both changes were rejected. The corrected browser restores density and visible history. Tools lost repeated headings and metadata scaffolding. Statistics uses the existing metric scale instead of an oversized local value. Review's colorful pills and tall editor fields were preserved to honor explicit user preferences.

The critic accepted the corrected browser, tools and import desktop compositions, then requested tighter statistics framing and closer semantic chart hues; those corrections were made. This is a desktop visual judgment, not a usability-study result or a claim of complete Anki parity.

## Evidence

The offline gallery is `hierarchy/whole-app-redesign-v4.html` in the thread visualization directory. It embeds 24 actual Electron screen/state pairs and requires no server. Source captures are in `whole-app-direction-4-final`; the baseline is `whole-app-direction-3-final`.

Validation results are appended after the final checks.

## Final verification

- `pnpm check`: formatting, lint and all eight type checks passed.
- `pnpm test`: all eight workspace test tasks passed, including editor, statistics and filtered-deck browser audits.
- Packaged browser toolbar: scope, Cards/Notes mode and search survive viewport changes.
- Packaged workspace: settings and review/edit persistence passed; no Python or Qt runtime processes were present.
- Packaged transfers: file panels, frozen text/Mnemosyne imports, modern/legacy exports and collection restoration passed.
- Full Electron smoke: native menus/window frame, preview, editor, history/undo, compact and long-content inspectors, and profile restart passed. An arbitrary answer minimum height found by this run was removed; compact property spacing was corrected without shrinking typography.
- Final actual-app capture: 24 screen/state images, including import lower fields and review/summary. The offline comparison gallery embeds every pair.
- Brand guide, PNG swatch and PDF regenerated from shared primitives.
- 88-rule screenshot workflow records contextual review required, not automatic visual or accessibility certification.
- Rebuilt artifact: `apps/desktop/dist/Orbit.app`, build **335.11.46**. `/Applications` was not replaced. Process inspection found no remaining disposable Orbit test instances.
