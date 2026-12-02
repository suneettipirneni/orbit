# Due forecast parity

The dashboard uses the pinned Rust graph engine's complete due-day map, backlog
indicator, daily load and saved backlog visibility. Negative offsets and long
horizons are retained. The former 30-day SQLite forecast is no longer used by this
chart.

## Controls and presentation

Month (through day 31), three months (90), year (365), and all scheduled ranges
include their final day. Include overdue cards saves Anki's graph preference
without changing other graph settings. The compact chart shows total, rounded
daily average, tomorrow's count and native daily load. D3 tick-derived bins
use Anki's target of 70 bars (an approximate target, not a hard cap) and preserve all included counts. The Show forecast table control exposes each bin count and running total through
shared Table primitives in a keyboard-focusable scroll region. These bins
now use the same domain and tick thresholds as Anki's pinned future-due graph.

## Verification

The native test seeds overdue, today, 45-day and 400-day review cards plus an
overdue buried card. It verifies exact buckets, buried exclusion, selected-card
scope, empty searches, preference isolation and persistence after reopening.

Packaged Electron build 335.14.27 verifies month, quarter, year and all-scheduled
totals, adding overdue cards, returning to month, and preference persistence after
app exit. Its screenshot was inspected at desktop size. The regression is included
in `test:mac`. Workspace formatting, lint and type checks pass.

## Bin boundary comparison

Compared with pinned `ts/routes/graphs/future-due.ts`: no-backlog domains start at
zero, backlog domains start at the first actual day, period endpoints are 31/90/365,
and all-scheduled uses the actual final day. `d3-array` supplies the same ticks and
bin algorithm used by `scaleLinear().ticks()` and `bin()` upstream. Empty and
single-day domains retain finite averages in Orbit.

When a tick equals the final domain endpoint, D3 creates a final singleton bin.
Orbit labels only that final bin inclusive; the preceding bin excludes the endpoint.
This avoids overlapping browser drilldowns even though both bins have the same x1.
Fixed boundary tests cover five-day annual bins, the singleton endpoint, negative
partial bins, actual positive backlog extents, and one-bin membership across very
wide ranges.

Series regression tests verify empty, overdue-only and single-day scopes, inclusive
31/90/365-day endpoints, and very wide positive/negative offsets without dropped or
double-counted cards. Packaged table checks sum all displayed counts, verify every
running total and return to the chart.

## Browser drilldown

Nonzero table counts now open the matching cards in the browser. The collection
owner resolves the current search scope, original filtered-deck due dates,
second-based learning due dates and inactive-card exclusions before returning an
explicit card-ID query. It validates inclusive integer bounds. Native comparisons
cover every queue (-3 through 4), all four card types, four due offsets, filtered
and ordinary due dates, and three ranges. For each case, browser membership is
checked against native forecast buckets. Empty ranges return `cid:0`.

Packaged build 335.14.32 verifies the overdue table link opens exactly its expected
card row in the browser. HTTP tests reject malformed scopes, non-boolean
preferences, fractional/unsafe bounds and inverted ranges before dispatch.

Build **335.15.34** passes the packaged range/backlog/table/drilldown regression
with the D3 bins. `/tmp/orbit-forecast-current/due-forecast.png` was inspected:
integer day labels, chart axes and summary values remain readable in the existing
calendar/forecast layout. The fixture is sparse; this is not a populated statistics
visual audit. Forecast unit tests and repository formatting/lint/types also pass.
