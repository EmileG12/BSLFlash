# DictionarySignVideo.test.tsx

**Path:** `src/components/DictionarySignVideo.test.tsx`
**Tests:** [DictionarySignVideo](../components/DictionarySignVideo.md)

## Coverage

- Starts paused behind a "Play Standard sign" overlay, with no native controls on the `<video>`.
- Clicking the overlay calls `play()` once, shows native controls, and removes the overlay.
- Dispatching `ended` on the video brings the overlay back.
- `DictionarySignVideoPlaceholder` shows "No video yet".

## Notes

jsdom does not implement media playback, so `HTMLMediaElement.prototype.play` is stubbed to resolve and `pause` is stubbed to a no-op in `beforeEach`. Playback end is simulated by dispatching a plain `ended` `Event` on the element. Interaction uses `@testing-library/user-event`, in the jsdom unit suite. No router or query client is needed.
