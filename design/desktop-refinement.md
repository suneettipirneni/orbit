# Desktop refinement — December 1, 2026

Build: 0.1.0 (335.8.20), apps/desktop/dist/Orbit.app.

Direction: a compact analytical workspace, with one dominant work surface per route. White content, neutral navigation, sky-blue primary actions and selection, quiet Inter typography. Flat secondary actions and colorful review pills remain intentional exceptions.

## Reference study

- Gr8r Studio preview and live Home/Tasks screens: https://github.com/gr8rstudio/gr8r-studio/blob/main/docs/preview.png
- Gr8r tokens and shell: https://github.com/gr8rstudio/gr8r-studio/tree/main/src/styles
- Kumo Resource List and toolbar: https://kumo-ui.com/blocks/resource-list/ and https://kumo-ui.com/components/toolbar/
- Untitled UI dashboard: https://dribbble.com/shots/23324564-Analytics-dashboard-Untitled-UI
- Linear's 2026 refresh: https://linear.app/now/behind-the-latest-design-refresh

Borrowed relationships, not a new product identity: coherent content edges, quieter navigation, lighter internal dividers, summary followed by tools and useful content. Did not adopt large dashboard greetings or oversized headings.

## Changes

Shared controls now use a quieter, visible focus treatment. Embedded source controls have a library-owned flush variant. Neutral palette and table-divider roles distinguish navigation, surface boundaries, and row separators. Metrics have an 18/24 role while page titles stay 14/20.

Browser search and selection commands are grouped into labeled menus, retaining native commands and focus return. Ordinary row states use dot plus text; exceptional states retain badges. Card information separates content from schedule; the inspector groups answer, properties, metrics, and history with usable result navigation.

Library emphasizes summary, study queue, then a full-width outlook. Availability remains accessible through By deck. Statistics separates its metric selector from the primary chart and reduces retention to a supporting summary. Import is a settings/mapping workbench. Settings uses aligned divided rows. Sync leads with connection/action context. Backups clarifies inventory and restore differences.

New composition uses Tailwind utilities and existing shared primitives. Custom editor CSS remains where it targets Tiptap internals.

## Evidence

Screenshots are under the thread visualizations hierarchy folder. Compare `close-refined` with `desktop-direction`; `comparison.html` is an offline before/after gallery. `refined-final` contains responsive regression captures. The shared live-component swatch is `design-swatch.png` / `design-swatch.pdf` and its offline guide is `brand-guide.html`.

Fresh Astra design critic reviewed multiple rendered iterations. Initial import flex/grid precedence and narrow preview truncation were rejected and corrected. Final desktop disposition: materially stronger hierarchy and a coherent quiet workspace; no substantive composition defect identified in inspected frames. This is a design judgment, not user-study evidence.

## Validation

- pnpm check: formatting, lint, and all eight workspace type checks passed.
- pnpm test: all eight tasks passed.
- Electron smoke: native menu, card review/preview, profile restart, selection, dialogs, inspector geometry and long-content reachability passed.
- Browser tag catalog and native search/selection command checks passed during the toolbar change.
- Forecast/By deck view switching passed in the packaged app.
- Shared-component swatch rendering passed after updating its intentional metric-role contract.
- DesignParser all-rule workflow was run on the screenshot baseline; its 88 contextual rules remain review-required rather than being claimed as automated passes.

Remaining limits: this pass does not prove complete Anki feature parity or every populated/error state. Test fixtures are disposable and app capture processes are closed after each run. The packaged artifact is in dist; this does not assert that an independently installed copy has been replaced.
