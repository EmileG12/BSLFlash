# DictionaryCategorySection

**Path:** `src/components/DictionaryCategorySection.tsx`

**Purpose:** One section of the [DictionaryPage](./DictionaryPage.md) list: a heading followed by every word in that section as a [DictionaryWordButton](./DictionaryWordButton.md). The caller passes the words already filtered and sorted.

**Props:**

| Prop | Type | Description |
|---|---|---|
| `heading` | `string` | Section heading, the category name (or "Uncategorized"). |
| `words` | `DictionaryWord[]` | Words to show, already filtered and sorted by the caller. |
| `onSelectWord` | `(wordId: string) => void` | Passed to each word button. |
| `muted` | `boolean` (optional, default `false`) | Renders the heading in muted text. Used for the synthetic "Uncategorized" bucket, so it reads as a fallback rather than a real category. |

**Key behavior:** The caller is responsible for not rendering an empty section. The component does not check for an empty `words` array. Words are laid out in a wrapping flex row.

**Depends on:** [DictionaryWordButton](./DictionaryWordButton.md), `cn` from `@/lib/utils`, the `DictionaryWord` type from [useDictionaryWords](../hooks/useDictionaryWords.md).

**Used by:** [DictionaryPage](./DictionaryPage.md).
