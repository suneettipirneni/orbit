# Desktop refinement pass — December 1

Direction: preserve Orbit's quiet Inter typography, white surfaces, sky-blue actions,
stock shared primitives and compact desktop workspaces. User approved the direction
and requested further refinement, a Preferences sidebar, and stock active breadcrumb
styling. Review action pills remain intentional per the user's earlier request.

## Changes and evidence

- Preferences uses the shared Sidebar, SidebarMenu and SidebarMenuButton instead of
  vertical Tabs. Selection is exposed through aria-current, with ordinary Tab/Enter
  keyboard navigation. The settings area retains its existing controls and dialogs.
- Removed toolbar and global h1 typography overrides that enlarged BreadcrumbPage.
  Packaged controls verify its size and line height match BreadcrumbList and that
  its weight is the stock normal weight.
- The editor's properties, content and preview headings now share a 48px header
  row. Their actual captured baselines were inspected after correcting the separate
  single-template preview grid rule.
- Deck rows stop repeating the parent name under the leaf while the dedicated parent
  column is visible. Compact rows keep the context. A display-only DeckPath keeps
  the leaf readable in preview/inspector chrome and uses the leaf plus a full-path
  tooltip in the narrow editor properties column. Stored names/templates are untouched.
- Card metadata uses the next spacing step so state/tag badges do not crowd adjacent
  values. The inspector remains full-height with actions at the bottom.

Build **335.15.17**: `pnpm check`, packaged control checks, and packaged Notes/Cards
preview regression passed. Captures were produced by
`apps/desktop/scripts/capture-current.ts`, using a disposable five-card collection.
Screens include deck queue, study, browser, preview, editor, Preferences, note types,
media, backups and collection tools. The sparse collection is not evidence of
production-scale density or statistics behavior.

A fresh Astra 6 medium critic reviewed the baseline. Accepted findings concerned
redundant hierarchy, path readability, editor alignment and metadata spacing. Its
suggestion to remove review pills was rejected because the user explicitly requested
those pills. UI Harmony's all-rule screenshot workflow was run at
`/tmp/orbit-refinement-rules`; its 88 contextual checks remain needs-review, not an
automated design approval. Statistics, transfer flows and populated long-content
states remain in the broader refinement audit.

## Separate in-progress parity work

Back-only autoplay now has an explicit sequence of original side/index references.
Unit tests cover front duplicates, cross-side deduplication, distinct TTS settings,
unchanged inline indices and autoplay-off behavior. The real React/browser test now
verifies MessageChannel transport through the sandbox bridge for browser and native
playback paths, manual replay, original inline indices, empty sequences, and disabled
autoplay. The browser path captures mixed file/TTS entries at the playback boundary;
it does not claim audible hardware speech verification. Existing playback-state tests
exercise file/speech sequencing, cancellation and errors, and the browser test decodes
a real WAV. All these checks and renderer TypeScript pass.

## Full local regression after preview and forecast changes

`pnpm test` passes across all eight workspace tasks (three cached), including the
editor, statistics, and filtered-deck browser interaction audits. The first run
caught a stale editor assertion for weight 500; source and reviewed screenshots
use the shared semibold token (550), so that expectation was corrected. The rerun
completed successfully in 1m16s; log: `/tmp/orbit-v1-regression.log`.

The populated `statistics-wide.png` from
`/var/folders/1v/_pt1s9bd3m7c971lh6kbdhf00000gn/T/orbit-statistics-H6ThVx` was inspected.
The breadcrumb uses quiet stock active-item typography; summary labels, section
headings and tab/table labels keep a consistent hierarchy. Chart labels and legends
remain readable with populated reviews. This covers the displayed statistics view,
not every overlay, dataset, or other app screen. Final app-wide refinement and the
remaining desktop parity inventory are still open.

## Final critic follow-up: navigation and deck paths

Mac build **335.15.53** includes the scoped visual corrections from the fresh
Astra 6 medium critic. Collection tools now uses stock SidebarMenu rows, matching
Preferences rather than painting vertical Tabs as oversized tiles. Counts remain
in SidebarMenuBadge, and the narrow-layout select remains available. Page titles
continue to use stock BreadcrumbPage without typography overrides.

DeckPath no longer artificially limits its parent to half the available width;
the two-level fixture is readable in both the inspector and preview. Notes uses
the same component for sibling-card locations. The workspace sidebar has an
explicit footer boundary and bottom scroll clearance.

Fresh packaged captures: `/tmp/orbit-refined-screens/` (12 states, including the
Notes inspector and fully scrolled sidebar). The critic accepted Collection tools,
Cards inspector, preview, and the footer boundary. Direct inspection of the extra
Notes and sidebar-bottom captures confirms the shared path and accessible final
navigation rows. The screenshot helper initially selected a scope rather than
switching modes; it was corrected and the complete capture run passed.

Validation: `pnpm check`, desktop TypeScript after capture-script changes, and
packaged `finder-open.ts` passed, including empty-card cleanup through the revised
navigation and process cleanup. Log: `/tmp/orbit-refinement-finder.log`. The prior
full packaged suite applies to build 335.15.44; it was not rerun in full for these
scoped presentation changes. The 88-rule worksheet at
`/tmp/orbit-refinement-final-rules/` is marked needs-review, not an automated
visual approval. The acceptance here is limited to the inspected states and
critic findings; remaining V1 parity and release gates stay open.
