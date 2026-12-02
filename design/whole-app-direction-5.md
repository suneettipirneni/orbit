# Whole-app redesign · direction 5

## Direction

A compact collection workbench with quieter supporting context. The user's white, sky-blue and Inter identity, stock shared shadcn/Base UI controls, tall note fields, full-height inspectors and colorful review pills remain intentional constraints.

The dominant task is finding a deck/card and acting on it. Library rows therefore lead; daily context and the forecast sit below. Browser search leads its toolbar, with filtering in the builder and relevant column headers. The selected answer is readable without a nested box; history totals become a short contextual line.

## Structural changes

- Library: worklist first; paired daily summary and forecast below rather than three equally weighted sections.
- Browser: wider search, reduced toolbar duplication, lighter answer presentation, compact history summary. Column filters retain tag/deck autocomplete and are exercised by the interaction audit.
- Template editor: two coordinated header bands replace repeated headings, recovering canvas height. Source and preview have explicit scopes. Note editor fields retain their requested height.
- Note types: grid entries expose actual front/back examples; inspector headings quantify fields/templates.
- Statistics: metric/retention rail alongside the main review chart; table follows as a distinct analytical task.
- Settings: both categories are directly visible in a bounded two-track form instead of nested navigation.
- Tools: check navigator beside the result workspace; result count/search/check action share a toolbar; raw report has a disclosure affordance.
- Media: type navigation and collection controls are separated; duplicate count row removed.
- Backups: restore-point identity groups date and filename, with adequate filename space.
- Sync: session activity beside account/settings, with one sign-in action.
- Filtered deck: preview action and eligible count belong to the same result header; partial-result scope remains visible.
- Review: content and colorful actions group together at the default 820px window as well as wider windows. Small viewports retain full-size content.

## Reference / review

User-supplied dense SaaS screenshots remain the primary anchors. Current [Untitled UI application examples](https://www.untitledui.com/react/application-ui), [Cloudflare Kumo](https://kumo-ui.com/), and [gr8r Studio](https://github.com/gr8rstudio/gr8r-studio) were consulted. Source examples inform composition rather than replacing the shared component library.

Fresh Astra 6 medium agents implemented separate screen groups and independently critiqued actual Electron captures. The first candidate paired library metrics/forecast above the table; rejected because it demoted the actionable deck rows. The second puts the worklist first. The critic accepted structural progress in settings/statistics/template/media and the calmer browser, then requested source/preview scope labels, report disclosure and removal of repeated counts; applied.

Electron CDP verified the loaded custom font as Inter (Inter-Regular), with computed family Inter Variable. A screenshot-based suspicion of fallback was disproven rather than patched with arbitrary font changes.

## Evidence and limits

The offline `hierarchy/whole-app-redesign-v5.html` gallery embeds before/after Electron screenshots against direction 4. The primary capture is 1360×800 with representative disposable collection data; standalone review windows have their own dimensions. The note editor and already suitable supporting dialogs are reviewed/preserved, not claimed as newly redesigned.

This pass does not claim complete Anki parity, live AnkiWeb verification, or a user study. Screenshot rule results require contextual judgment, not automatic aesthetic certification.

## Final verification

- `pnpm check`: formatting/lint and all eight type checks passed.
- `pnpm test`: all eight workspace test tasks passed; editor/batch, statistics and filtered-deck interaction audits included.
- Updated browser audit paths use the retained column-level tag/deck filters, including autocomplete and apply/clear behavior.
- Packaged browser toolbar preserves Cards/Notes mode, query and scope across widths.
- Packaged workspace persists settings and edited review content/rating; no Python/Qt runtime process appeared.
- Full Electron smoke passed native menu/window-frame, preview, history, compact/long inspectors, editing and profile restart.
- 24 final Electron screenshots captured and compared; a separate editor study covers 1360px and 390px.
- The 88-rule screenshot workflow records contextual review required; it is not an automated aesthetic pass.
- Mac artifact `apps/desktop/dist/Orbit.app` is build **335.12.12**. `/Applications` was not replaced.
- Final filtered-deck audit passed after the result-header change; brand HTML/PNG/PDF regenerated.
- Independent final critic verdict: developed and ready for the captured desktop states; long-content and increased-text-scale coverage is limited to the exercised smoke scenarios, not all possible cards.
