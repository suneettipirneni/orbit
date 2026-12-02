# Whole-app optical pass

Preserve the approved V7 compositions. This pass addresses close-up artifacts rather than changing the design direction.

## Corrections

- Card inspector: keep a single boundary between answer content and properties; remove the accidental empty strip between two rules.
- Card browser: account for the table's 24px horizontal inset when allocating its flexible question column. Keep manual column widths and intentional overflow for additional columns.
- Search menu: use the stock inset menu-item option for the iconless second-filter action so text aligns with neighboring commands.
- Selection toolbar: use the existing icon-sm button size for select notes, invert and clear, matching the adjacent command family.
- Filter preview: top-align metadata with the first line of wrapped questions/answers.
- Note types: use a concise mode-specific search placeholder; retain the full accessible search label.
- Card preview: use outline buttons around the stock ButtonGroupText segment, giving the joined navigation one consistent edge.
- Typography: replace raw 13px values with the control role; import section labels use the shared section role. Backup comparison status uses the stock Badge instead of a bespoke 11px chip.

## Verification

Inspect the actual packaged screen matrix, computed heading/field typography, bundled Inter loading, browser scroll width and inspector boundary styles. Compare affected states with V7. Run existing editor, browser density, filtered-deck and statistics regressions; separately verify visible timer work carried through this build. Record final evidence after capture.

## Deeper shared-state pass

- Select values now shrink and ellipsize while keeping the chevron visible; popup option labels wrap rather than clipping.
- Input groups apply disabled opacity once, keeping values and units coherent. Packaged measurements: group opacity 0.5, child input opacity 1.
- Deck-option and import form selects use the same 36px height as their inputs; compact toolbar selects retain their smaller size.
- Backup minimum interval and custom-study tag search no longer use an outline shorter than their input.
- Settings adopts category navigation and simple divided rows from the supplied reference, using stock vertical Tabs.

## Verified evidence

- Packaged matrix captured all states in optical-deep-final; supplementary settings/menu captures in optical-settings-final.
- Card browser table: client width 735px, scroll width 735px; tag-count badges fit.
- Inspector reading section has a 1px top boundary and no bottom boundary, avoiding the duplicated separator.
- Inter loaded in captures.
- pnpm check: all eight tasks passed. pnpm test: all eight tasks passed, including editor/batch, browser density, statistics and filtered decks.
- Latest packaged app: 0.1.0 (335.13.15). Disposable capture profiles closed after use.
- Gallery: hierarchy/optical-pass-gallery.html in the session visualization directory.

## Final critic loop

- Field manager names left-align after the drag handle regardless of the sort badge. Font/size labels use the same gap; direction/select and sorting control align.
- Columns menu uses a 192px minimum width so Original position stays on one line.
- Timer, Audio and Siblings overflow was traced to the stock switch's 12px expanded hit area extending beyond the right scroll boundary. Their rows now reserve that space, preserving the click target. All three measured without horizontal scroll overflow and were recaptured.
- Latest build supersedes the above: 335.13.19. Final check passed all eight tasks. Full regression suite passed before the final layout-only corrections; targeted packaged captures passed afterward.

## Long-content regression

The packaged control test uses a real long preset name and reproduced a 602px selected value overflowing its dialog. The preset Field and flex row now explicitly permit shrinking. Build 335.13.24 passes selected-value truncation, fully readable wrapped options, Escape focus restoration, matching form geometry, switch-section scroll bounds, settings keyboard navigation, backup input containment and single-layer disabled opacity. The test is included in test:mac. pnpm check passed all eight tasks.
