# Whole-app redesign · direction 7

The working brief is a calm study workspace with a compact, readable data workbench. White surfaces, sky-blue actions and Inter remain. References are the user's supplied dashboard/management screens, Untitled UI application layouts, Kumo's control/material hierarchy and gr8r Studio's focused work surfaces.

## Structural changes

- Library: open deck table owns the main plane; a contextual Today rail holds the next session, collection totals and seven-day forecast. Selecting a deck replaces that context with the existing full-height inspector. All sortable columns and direct row study actions remain.
- Shell: continuous white workspace, simple sidebar boundary and native titlebar integration. Sidebar uses the stock sidebar variant instead of an inset rounded enclosure.
- Browser: separate Cards/Notes identity, aligned search/action toolbar, framed data region and clearer inspector reading hierarchy. First capture made rows too tall; restored the shared 36px row height and reduced framing after critique.
- Note editor: properties and tags form a left rail, tall writing fields occupy the center, and preview has its own right pane. Existing note deck/type remain intentionally read-only; creation uses stock selects.
- Template editor: persistent card type and template-file navigation, separate source heading and preview pane.
- Statistics: metrics/retention share the top row and history occupies the report width. Reduced plot height after screenshot review to expose more daily records.
- Note types: side-by-side front/back specimens, compact gallery metadata and consistent page title.
- Media: compact gallery with clear heading and content-led previews.
- Tools: diagnostic navigation alongside the result set, keeping actions adjacent to their output.
- Settings: labeled groups beside bordered form surfaces.
- Sync: collection totals attached to account connection, then activity and configuration.
- Backups: restore-point context above recovery history and retention information.
- Review: horizontal queue counts improve the header balance; colorful pill grading actions remain as explicitly requested.
- Shared typography: metadata increased from 11px to 12px/16px; main content titles consistently use ScreenTitle's quiet 18px/24px role.

## Visual review

Fresh Astra 6 medium agents implemented workbench and management surfaces; an independent critic reviewed actual packaged Electron frames. V7's structural gains were retained. The first iteration's browser density loss, overly tall Today rail, heading drift and cramped editor chevron were corrected. Native titlebar space and colorful review actions intentionally remain despite initial critic suggestions to remove them.

Import/export, filtered deck, search options, card info, preview and supporting dialogs are included in the full capture matrix. Their already task-appropriate internal structures were retained and inspected with the revised shell/type system. This is not a claim that every dialog was rebuilt or all Anki parity gaps are closed.

## Verification

Evidence and final build details recorded after the final capture. The 88-rule screenshot workflow remains contextual review, not an automated certification of aesthetics or accessibility. Desktop design is the focus; regression scripts also exercise compact editor/browser/statistics flows.

Final app: `apps/desktop/dist/Orbit.app`, build **335.12.58**. The installed `/Applications` copy is not replaced by packaging.

- `pnpm check`: formatting, lint and eight type-check tasks passed.
- `pnpm test`: all eight workspace tasks passed; editor/batch, statistics/drill-down and filtered-deck flows verified. Browser density measured 36px rows and 13 complete rows at 1280 × 720.
- Packaged native verification: direct deck-row study, native titlebar alignment, sidebar containment and collapse/reopen passed.
- Offline brand guide, PNG swatch and PDF regenerated from shared components; typography, interaction and compact-width checks passed.
- Actual Electron screenshot matrix includes 25 states in `hierarchy/whole-app-direction-7-final`; offline before/after viewer is `hierarchy/whole-app-redesign-v7.html` in the visualization directory.
- Capture exercised review grading, session summary, media check, backup creation, template opening and import field reachability using disposable profiles, closed in `finally`.
- Final independent visual critique found no major blockers in browser/editor/statistics/settings. Browser retains horizontal scrolling when configured columns exceed its available pane width; this remains a minor visible tradeoff.
