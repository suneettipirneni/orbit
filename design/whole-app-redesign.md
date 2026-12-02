# Whole-app redesign — December 1, 2026

Packaged artifact: `apps/desktop/dist/Orbit.app`, version 0.1.0 (335.8.56).

## Direction and comparison

The previous miniature-toolbar composition was rejected by the user. This iteration separates window navigation from page identity, makes ordinary content readable, and gives each workflow an intentional working surface. It retains white, sky blue, Inter, shared shadcn/Base UI primitives, full-height inspectors with footer actions, and the review screen's intentional colorful pills.

References: the user's Axon dashboard/overlay and coffee-queue screenshots, Gr8r Studio's preview, and the previously inspected Kumo, Untitled UI and Linear screens. The reference relationships are compact functional grouping, restrained emphasis and consistency between screens and overlays.

Shared roles: page 18/24, object 15/22, section 14/20, body and control 13/20, caption 11/16, metrics 22/28. Standard controls are 36px, small controls 32px, data-grid rows 36px. This deliberately replaces the former 32px grid rows and uniformly small hierarchy. Sidebar width is 224px. OS traffic lights and drag regions are retained.

## Screen families

- Library: separate page heading, three compact summary cards, substantial study queue, subordinate forecast.
- Browser: search beside page identity, views/filters together, consistent pale-sky inspected selection, more readable grid rows. Quick filters remain directly available on desktop.
- Note editor: full-width metadata, clear field headings, tall authoring fields, independently framed live preview.
- Template editor: source-local tabs and separately owned preview controls.
- Note types: front/back samples with dedicated metadata, compacted after the critic rejected overly tall cards.
- Statistics: coherent chart cards, readable metric hierarchy, shorter primary chart and grouped retention data.
- Settings: category navigation and grouped panels; fixed collapsed helper-text columns.
- Sync and backups: activity/history as the primary surface, supporting account/retention information organized separately.
- Media and collection tools: purposeful asset/result workspaces and category navigation.
- Import: mapping/preview beside settings, scrollable body with a separately reserved footer. Last tag field was focused, scrolled and verified above the footer.
- Export: two-column content/options, correctly composed and spaced checkbox fields.
- Review and summary: calmer session header, deliberate card reading hierarchy and retained colorful rating pills. Captured at 820px and a verified 1360×800 viewport.

## Evidence

Thread visualization directory `hierarchy/whole-app-final` contains the populated page/overlay captures. `hierarchy/whole-app-redesign.html` is a direct-open before/after gallery against `desktop-direction`. The brand guide and PNG/PDF swatches were regenerated from the real components and tokens.

Fresh Astra medium agents implemented editor/secondary page families and critiqued actual screenshots. First render was rejected for excess retention whitespace, overly tall type samples, fragmented field headings and browser selection inconsistency. Those were revised. Final composition was accepted for this iteration. The browser toolbar now uses its stock view Select up to a 960px content width and restores view tabs above that. A packaged test verifies a single toolbar row at 1360px with the inspector open, preserves views and queries across resizing, and exercises both Cards and Notes. No user-study or full parity claim is implied.

## Verification

- Formatting, lint and all eight workspace type checks passed.
- Full `pnpm test`: all eight tasks passed, including editing/media, batch actions, browser filters, statistics drill-downs and filtered-deck workflows.
- Shared swatch rendering passed with the new explicit typography roles.
- Packaged captures exercised every listed family, review grading/session end and lower import-field reachability.
- Node library test and packaged clock-controlled test verify automatic study-day refresh, changed cutoff, bounded retry and updated totals.
- The 88-rule screenshot workflow was run; contextual rules remain review-required, not claimed as automated passes.

The overnight-refresh change uses the active scheduler's cutoff rather than civil midnight; the apparent forecast weekday discrepancy was correctly traced to Anki's configured study-day rollover. No forecast date shift was made.

The packaged app is rebuilt in dist. An independently installed copy is not asserted to have been replaced. Complete Anki feature parity and all populated/error states remain outside the evidence established by this iteration.
