# Whole-app redesign · direction 6

## Composition

Orbit is a study workspace first, a card inspection workbench second, and a note authoring surface when editing. The white, sky-blue and Inter direction remains, using shared shadcn/Base UI controls and Tailwind composition.

- Workspace: narrower navigation, stock inset Sidebar variant, aligned identity below native Mac controls, a bounded working surface, and full-height detail panels. Native titlebar remains at the top edge and draggable.
- Library: deliberately closed inspector on launch; compact daily totals; larger deck identity rows with direct Study actions; forecast in its own readable region. Sortable numeric columns remain because they support comparing and ordering decks.
- Browser: dense grid retained; wider selected-card reading panel, quiet answer surface, compact properties/history and persistent bottom actions. Sidebar search containment and collapsed navigation verified.
- Note editor: properties move into a compact top band, tags below the writing surface. Tall fields and live preview gain width.
- Template editor: persistent card-type navigation beside source and preview; full source labels and stock line tabs.
- Note types: gallery-first card specimens; list view retained; selected specimen gets a stock blue Check badge.
- Statistics: horizontal measure selector, trend/retention relationship, then daily data. Second iteration shortened summary and chart to expose rows at 1360×800.
- Settings: open aligned preference rows with clearer section ownership and compact vertical spacing; unnecessary reset Card wrappers removed.
- Tools: diagnostic categories above results; fixed the TabsList height conflict found by clicking the actual packaged UI.
- Media: larger previews, open toolbar/grid plane; redundant outer framing removed after critique.
- Backups: recovery identity and retention summary, with restore comparison preserved.
- Sync: account connection comes first, followed by activity and settings.
- Review: white card material and stronger question contrast; colorful grade pills and native card rendering preserved.
- Import, export, filtered-deck, card-info and supporting dialogs were recaptured in the new shell; their task-appropriate internal layouts were preserved rather than replaced gratuitously.

## Reference and critique

Reviewed current [Untitled UI application examples](https://www.untitledui.com/react/application-ui), [Kumo](https://kumo-ui.com/) and the user's [gr8r Studio](https://github.com/gr8rstudio/gr8r-studio) anchor. Fresh Astra 6 medium agents implemented independent screen groups and critiqued real Electron screenshots. The critic judged V6 a substantive improvement, strongest in the editor and browser. Corrections included sidebar overflow, wrapped search text, selection affordance, statistics fold and redundant media framing.

Retained Total sorting in the library despite the critic suggesting removing the column: this is an intentional comparison capability. Retained colorful review pills because the user explicitly requested them. No changes to user-authored card CSS were made; review material changes apply only to Orbit stock faces.

## Evidence

Offline comparison gallery: `hierarchy/whole-app-redesign-v6.html` in the visualization directory. Final actual Electron captures: `hierarchy/whole-app-direction-6-final`. Includes launch, selection, editor, template, analytics, tools, media, backup, settings, sync, import/export, filtered-deck, review and summary states.

- Full workspace suite passed: 8 tasks, including editor/batch, statistics and filtered-deck interactions.
- Formatting, lint and all 8 type checks passed.
- Packaged browser toolbar preserves Cards/Notes mode and search across desktop widths.
- Packaged review persisted an Easy rating; no Python/Qt runtime process present; test app exited.
- New `redesigned-workspace.ts` verifies direct deck-row study, native titlebar alignment, sidebar containment and collapse/reopen. Added to `test:mac`.
- Whole-app capture exercises media check, backup creation, template opening, import field reachability and review grading/session summary using disposable profiles.
- 88-rule screenshot workflow recorded contextual review required; it is not an automated aesthetic or accessibility certification.

Final app: build **335.12.35** at `apps/desktop/dist/Orbit.app`. Installed `/Applications` copy was not replaced. This redesign does not assert complete Anki parity or exhaustive content/accessibility verification. Desktop composition was the focus; the existing regression suite covers some compact states but not every long-content variation.
