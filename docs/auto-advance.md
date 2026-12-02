# Automatic answer advance

## Reference

Pinned Anki 26.09.4 source in `packages/anki-core/.cache/anki-26.09.4`:

- `qt/aqt/reviewer.py`: question/answer timeout handlers, explicit start/stop, focus checks and audio completion handling.
- `ts/routes/deck-options/AutoAdvance.svelte`: separate question and answer durations, wait-for-audio, question and answer actions.
- `ts/routes/deck-options/SpinBoxFloatRow.svelte`: duration range 0–9999 seconds; fractional values accepted.

The public manual describes starting auto advance from the review More menu: https://docs.ankiweb.net/deck-options.html#auto-advance

## Implemented

- Timer settings use the shared form primitives for fractional durations, question/answer actions and waiting for audio. Zero disables that side's timer.
- Each queued card carries its home deck's settings. Activation is per session and off by default, with a More-menu checkbox, Shift+A shortcut and a visible stop control.
- Questions reveal the answer or show a reminder. Answers bury the card, grade Again/Hard/Good or show a reminder. Anki has no automatic Easy action.
- Burial validates the issued card and turn against the current queue and creates no review log entry.
- Browser media/Web Speech sequence state crosses the sandbox bridge through `onPlaybackState`. An elapsed timer waits for the whole sequence when configured, without restarting the delay. Native playback overrides manage their own lifecycle.
- Timers cancel on side changes and stopping. Review blur, hidden documents, editing, card information and operation failures stop automatic operation.

## Verified coverage

- Native tests cover defaults, fractional values, every action choice, idempotent retries, undo/redo, reopen and invalid settings; burial tests cover stale turns, queue state, absence of review logs and undo. A filtered-deck regression verifies home-deck settings.
- Playback unit tests cover mixed audio/speech sequences, late callbacks, cancellation, failures and empty sequences. A real-browser WAV test verifies the active-to-idle bridge transition.
- Packaged Electron tests cover off-by-default activation, main-window Shift+A toggling, timed reveal, every answer action, question and answer reminders, saved fractional settings, manual grading, next-card cancellation and waiting for two consecutive audio files. A separate case verifies timed reveal before audio ends when waiting is disabled. Typed-answer checks preserve the entered comparison through automatic reveal, verify iframe Shift+A without intercepting typed A, and leave both zero-duration sides unchanged.
- Native blur is exercised through the BrowserWindow event and preload IPC path. The background automation environment cannot activate native windows reliably; ordinary macOS window switching remains a manual verification item.

## Remaining verification

- Real macOS focus switching, rather than a dispatched native blur event.

The packaged checks are included in `test:mac`; these remaining cases are not implied by the passing action tests.
