# DictionaryWordDetailModal

**Path:** `src/components/DictionaryWordDetailModal.tsx`

**Purpose:** The full sign detail for one word, shown in a dialog opened from a [DictionaryWordButton](./DictionaryWordButton.md) on [DictionaryPage](./DictionaryPage.md). It shows the definition, then every sign variant with its video(s).

**Props:**

| Prop | Type | Description |
|---|---|---|
| `word` | `DictionaryWord \| null` | The word to show. The dialog is open when this is non-null. |
| `onClose` | `() => void` | Called when the dialog requests close (overlay click, Escape, or close button). |

**Key behavior:** The dialog's `open` state is `word !== null`, and any close request calls `onClose`. Content renders only when `word` is set, so the dialog is empty while closing.

Inside the dialog:

- The title is `word.word` and the description is `word.definition`.
- If `word.signs` is empty, a single [DictionarySignVideoPlaceholder](./DictionarySignVideo.md) is shown.
- Otherwise each sign gets its `label` ("Standard" for the primary sign, the variant name otherwise) and a row of [DictionarySignVideo](./DictionarySignVideo.md)s, one per video. A sign with no videos shows a placeholder in place of the videos.

The content area is capped at `85svh` with vertical scrolling.

**Depends on:** [DictionarySignVideo](./DictionarySignVideo.md) (`DictionarySignVideo`, `DictionarySignVideoPlaceholder`), `Dialog` and related parts from `src/components/ui/dialog`, the `DictionaryWord` type from [useDictionaryWords](../hooks/useDictionaryWords.md).

**Used by:** [DictionaryPage](./DictionaryPage.md).
