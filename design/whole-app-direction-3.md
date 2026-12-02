# Whole-app redesign · direction 3

This pass changes the allocation of space and attention across the application. It preserves Orbit's white/sky-blue/Inter identity and shared shadcn/Base UI interaction primitives.

## Composition

- Shared workspace: one integrated navigation/title/action bar. Profile, location, count/date and actions share a single row when space permits. The redundant page-title tier is gone.
- Library: the deck queue leads the page edge to edge. Today's facts and compact forecast follow it as supporting information. The selected deck remains in a full-height inspector.
- Browser: Cards/Notes, scope, search, quick filters and columns share a toolbar. Search options use an accessible icon trigger; direct deck/tag/state filters remain available at desktop widths. The inspector remains independent of the table toolbar.
- Note editor: destination, note type, template controls and tags form a properties rail beside the writing surface and preview. Field sections are flatter and taller. On smaller widths the properties remain above the fields.
- Note types: comparison table by default, with identity, field schema, template count and note count. Optional grid remains available but no longer repeats full source examples. The selected type owns the substantive preview in its inspector.
- Statistics: compact history metrics and retention above a full-width review chart; daily records follow directly.
- Settings: bounded preference sheets with horizontal categories and readable label/control distances.
- Collection tools: diagnostic categories beside the result workspace.
- Media: coordinated asset toolbar and workspace.
- Backups: storage and retention context precede history and restore comparison.
- Sync: account/connection controls lead, server information sits alongside, collection counts remain quiet metadata.
- Shared table selection now consumes the accent role, bringing note types and backup history into the same sky-blue selection system.

Review/card content presentation and import/export behavior were retained and re-captured. This is not a claim that every dialog was independently redesigned or that Anki feature parity is complete.

## References and decisions

- [Untitled UI application examples](https://www.untitledui.com/react/application-ui): coordinated hierarchy, content grouping and compact control families.
- [Kumo](https://kumo-ui.com/): restrained utility surfaces and control material.
- [Gr8r Studio](https://github.com/gr8rstudio/gr8r-studio/blob/main/docs/preview.png): readable object lists and supporting metrics. Its large greeting/header and purple identity were not adopted.
- User-supplied dense tables, full-height inspectors and Axon dashboard states: priority on useful work over decorative framing.

A fresh Astra 6 medium critic inspected baseline, first pass and corrected captures. Corrections included reducing library whitespace, restoring direct filters, compacting stretched statistics summaries, narrowing settings, aligning note-type rows and fixing editor properties overflow. The critic accepted the overall direction after identifying the final editor overflow correction.

## Evidence

Actual Electron screenshots and an offline before/after gallery are in the thread visualization directory under `hierarchy/whole-app-direction-3-final` and `hierarchy/whole-app-redesign.html`. Disposable data was used; dates and counts can differ between captures. The screenshot-only 88-rule workflow reports contextual review required, not automatic aesthetic/accessibility certification.

## Final validation

- `pnpm check`: formatting, lint, all eight type checks passed.
- `pnpm test`: all eight workspace test tasks passed, including editor/batch workflows, statistics and filtered-deck persistence.
- Packaged browser toolbar: single desktop row, quick filters visible, Cards/Notes search and scope retained across widths.
- Packaged workspace: preferences save/reopen, review editing and persisted Easy rating passed. No Python or Qt runtime process was present, and the test app exited.
- Final capture: 24 screen/state images. The editor properties rail additionally passed `scrollWidth <= clientWidth + 1`.
- Final independent critic inspected the corrected editor and restored browser quick filters, accepting the final captures over baseline with no remaining material visual issue in those inspected states.
- Mac artifact: `apps/desktop/dist/Orbit.app`, build **335.10.51**. The `/Applications` copy was not replaced.

The regression toolbar test now verifies the redesigned persistent scope picker at both widths, while retaining the existing direct-filter visibility and search-preservation assertions. The former expanded scope tab assumption was intentionally retired with the unified toolbar.

## Desktop integration follow-up

The broader Electron smoke test exposed a 52px workspace identity row against the 48px native title-bar region. Reducing the shared row's vertical padding from 8px to 6px restores the common centerline without reducing control sizes. The typography contract now checks both the compact 15/22 heading and the stock breadcrumb's rendered regular weight.

Screenshot inspection also found chart tooltip labels touching their values. The shared chart primitive now provides an 8px minimum gap, covered by the keyboard-operated forecast tooltip assertion. See [rendered evidence](evidence/native-header-tooltip.png).

The full Electron smoke flow passed after both corrections: native frame alignment, stock controls, workspace search, collection undo/redo, daily limits, browser inspection, preview navigation, note edits/tags/copy/marks/conversion, compact inspector scrolling, and persisted sidebar state after restart. Formatting, lint and all eight type checks passed. This scope does not establish complete Anki parity.

## Integrated packaged regression follow-up

The broad Mac suite identified an undersized active search field beside the inspector (49.54px in the failing desktop scenario). The unified toolbar now allocates at least 256px to the search group and uses narrower outer padding. Below an 850px content width, Filters and Columns retain their icons, accessible names and native titles while hiding their text labels. This preserves the desktop single-row toolbar and at least 140px of editable search text in the sidebar scenario. [Rendered evidence](evidence/browser-search-allocation.png).

The integration tests also now find Export scope by its stock combobox label, check the server name within the redesigned Sync account description, and wait for initial background media sync to settle before deliberately blocking the shutdown transfer. The latter avoids a test-induced deadlock with correctly disabled sync settings.

All stages of the packaged Mac suite passed after these corrections, resumed sequentially at each failed checkpoint. This was not a single uninterrupted green run. Coverage included Node bundle/runtime checks, review and presets, Finder imports and sync conflicts, normal quit and host-loss cleanup, transfers, browser tags/appearance/toolbar/toggles/drag/navigation/sidebar, distributions, hourly reviews, study-day rollover, image occlusion, simulation, subdeck presets, limit policies, deletion, LaTeX and restore defaults. Formatting, lint and eight type checks also passed. The resulting app artifact is build 335.11.26; `/Applications` was not replaced.
