# December 2 close-up visual review

Final hardware follow-up: the user confirmed audible read-aloud output on
December 2. The earlier unverified-audio notes below are historical checkpoints.

The offline gallery contains real packaged-app captures from build 336.18.34,
using a disposable sample collection. It is visual evidence, not a claim that
every runtime workflow or populated state was exercised by that gallery.

## Inspected surfaces

- Note types: field labels and values have distinct hierarchy; the full-height
  inspector keeps primary and secondary actions together at the bottom. No
  overlap was observed in the 1440px capture.
- Collection tools: secondary navigation, section description and the selected
  check action form a clear reading order. This capture precedes running checks.
- Media: the empty state is readable, but search, sort and view controls had
  mismatched heights. The catalog composition now requests 36px stock variants
  for the adjacent sort and view controls. The same correction applies to note
  types. No CSS overrides were added to the primitives.
- Backups: summary labels, retention information and the empty history state
  are aligned. Populated backup behavior needs its functional test evidence;
  this screenshot only establishes the empty-state layout.
- Browser filters: the condition labels align with their selects, and footer
  actions remain separate from the condition builder.
- Card network access: title, explanation, field label, textarea and help text
  have distinct levels; the disabled save action and secondary cancel action
  fit the shared dialog footer without clipping.

The import capture exposed a numeric deck ID where a name should appear. Build
336.18.54 fixes that issue with named import targets returned by the API. The
earlier gallery remains labeled with its actual build.

## Validation and remaining evidence

The catalog size change passes formatting, lint, all eight workspace type checks
and the web build. `packaged-controls.ts` now measures control tops and heights
in both catalog toolbars. The expanded packaged check passed on build 336.19.3
with exit 0 (`/tmp/orbit-catalog-controls.log`). Both new toolbar captures were
visually inspected: search, sort and view controls have matching height and
alignment. The earlier full 336.18.54 run remains separate evidence.

## Fresh reviewer evidence

Build 336.19.8 passed `review-content.ts` for nine cases: tables/code, RTL/ruby,
typed answers, unbroken identifiers, long prose, images, video, rich cloze and
MathJax. Each case has front/back captures at 1440px and 400px. The long-answer
capture also reaches the final paragraph while keeping ratings visible.
Video decoded and advanced; images loaded; the outer viewport did not overflow.

Close inspection found and fixed two defects: displayed math inherited vertical
scrolling from its horizontal-overflow rule, and viewport grouping could remain
stale when a breakpoint changed without an intrinsic card-height change. Math
now reserves glyph space and suppresses vertical scrolling; grouping is reported
on window resize. The regression checks assert both conditions. Fresh math and
typed-answer desktop captures confirm the visual correction.

`/tmp/orbit-review-layout-final.log` records all nine cases passing with exit 0.
`/tmp/orbit-review-frame-browser.log` records the separate real-browser regression
for templates, media, typed answers, hints, MathJax and occlusion passing. The
37-image gallery is `orbit-review-gallery-dec2/index.html` in the thread's local
visualization directory. The original app gallery retains its earlier build label.

After Mac access became available, native UI verification enabled auto advance
in the actual reviewer, switched foreground to a new Finder window, observed
the auto-advance indicator disappear, and returned to Orbit. The More menu
confirmed auto advance remained unchecked. The session ended with “No cards
graded”; the temporary Finder window was closed. This closes the real focus
check. Audible speech remains unverified; automated playback evidence is not
an audible-output claim.
