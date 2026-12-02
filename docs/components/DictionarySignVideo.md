# DictionarySignVideo

**Path:** `src/components/DictionarySignVideo.tsx`

**Purpose:** The sign video element used by [DictionaryWordDetailModal](./DictionaryWordDetailModal.md), plus the "No video yet" placeholder shown where a word or sign has no video. The file exports two components: `DictionarySignVideo` and `DictionarySignVideoPlaceholder`.

**Props, `DictionarySignVideo`:**

| Prop | Type | Description |
|---|---|---|
| `video` | `DictionaryVideo` | The video to play. Only `video.url` is used. |
| `signLabel` | `string` | Used only for the play button's accessible label, e.g. "Play Standard sign". |

**Props, `DictionarySignVideoPlaceholder`:** None. It renders a `VideoOff` icon with "No video yet", in the same `aspect-video` footprint as a real video.

**Key behavior:** Videos are click-to-play, not autoplay. The `<video>` is always `muted`, `playsInline` and `preload="metadata"`. A poster-style overlay button (`Play`, labelled `Play <signLabel> sign`) covers the video until it is clicked. Clicking sets `playing` and calls `play()`. While `playing`, the native `controls` are shown and the overlay is removed. `onPause` and `onEnded` set `playing` back to `false`, which restores the overlay.

The code comment gives the reason for click-to-play: a filtered list can have many videos on screen at once, so they should not autoplay.

**Depends on:** `DictionaryVideo` type from [useDictionaryWords](../hooks/useDictionaryWords.md), `Play` and `VideoOff` from `lucide-react`.

**Used by:** [DictionaryWordDetailModal](./DictionaryWordDetailModal.md).

**Tested by:** [docs/tests/DictionarySignVideo.md](../tests/DictionarySignVideo.md).
