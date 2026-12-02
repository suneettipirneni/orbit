# Whole-app direction 2

The task surfaces now carry the hierarchy: study queue, card grid, authoring fields, review history, and maintenance results. The visual direction remains white, sky blue, Inter, and shared shadcn/Base UI controls.

## Composition changes

- Shared page header has a consistent 60px title/action row beneath native navigation. Sidebar selection uses the shared sky theme instead of a raised white tile.
- Library uses a divided facts strip so the study queue takes priority.
- Browser separates identity/actions, search/filter controls, and view scope. Result count is visible.
- Note fields have attached label/control headers; template editing has bounded card selection and separate source/preview context.
- Statistics connects metric selection, history and retention; daily drill-down follows the chart before forecasts.
- Settings uses section headings and divided preference rows.
- Media removes the extra enclosing card and redundant title; list rows use the shared data-row height.
- Collection tools uses compact horizontal library tabs and a flat results workspace.
- Backups replaces oversized KPI cards with an inline facts/retention strip.
- Sync places account connection and settings before session activity; collection totals are subordinate.
- Import file metadata is a compact strip; export options use the stock field legend and a restrained divider.
- Note type samples lose their redundant inner border. Focused review and rating pills retain their established design.

## Review and evidence

Fresh Astra medium implementation agents and an independent aesthetic critic reviewed the screen families. The first rendered pass identified stretched maintenance tabs, a duplicate media divider, and unsettled screenshots. These were corrected before final capture.

Evidence is in the thread visualization directory under `hierarchy/whole-app-direction-2`. Screens are captured from the rebuilt Electron app using disposable collection data. Screenshots are a design review, not proof of complete feature parity or every error state.

Final artifact: `apps/desktop/dist/Orbit.app`, build **335.10.25**. The installed `/Applications` copy was not replaced.

Validation: all eight workspace test tasks passed; formatting, lint and eight type checks passed. Packaged browser toolbar test passed with search/view retention across widths. Final capture covered 24 screen states and exercised review grading, session completion, selection, dialogs, and import footer reachability. The independent critic confirmed the final maintenance/media/backups corrections. The 88-rule screenshot audit remains contextual review-required; no automatic aesthetic or accessibility certification is claimed.

Packaged review verification also passed: study preferences save/reopen, review card editing, persisted Easy rating, no Python or Qt runtime process, and test-app process cleanup. The settings smoke test now follows the Collection tab and named preference group. Final semantic-only group labels do not change the captured appearance.
