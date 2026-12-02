# DictionaryCategoryChips

**Path:** `src/components/DictionaryCategoryChips.tsx`

**Purpose:** The category filter row on [DictionaryPage](./DictionaryPage.md). Multi-select chips, one per active category of either kind (topic and vocabulary-requirement), in one flat list.

It is a thin wrapper around [TagChipList](./TagChipList.md), the same way [TagFilterChips](./TagFilterChips.md) wraps it for the Browse directory. The difference is the data source: it reads from [useDictionaryCategories](../hooks/useDictionaryCategories.md) rather than the deck-tag hook. The selection semantics (AND) are applied by [DictionaryPage](./DictionaryPage.md) to the word list, not here.

**Props:**

| Prop | Type | Description |
|---|---|---|
| `selectedIds` | `string[]` | Ids of the categories currently active. A chip is `aria-pressed` when its id is in this list. |
| `onToggle` | `(id: string) => void` | Called with the clicked category's id. The parent adds or removes it. |

**Key behavior:** Fetches its own category list through `useDictionaryCategories`, so the parent passes only the selection. The page calls the same hook, and both share one React Query cache entry, so there is one request. It passes `heading="Filter by category"`, a fixed `headingId`, and `errorMessage="Categories unavailable — showing all words"` to [TagChipList](./TagChipList.md). It passes no `emptyMessage`, so the row renders nothing once the fetch has settled with no active categories and no error.

On a categories error, the chip row shows its note. [DictionaryPage](./DictionaryPage.md) also replaces the word list with its own failure message in that case.

**Depends on:** [useDictionaryCategories](../hooks/useDictionaryCategories.md), [TagChipList](./TagChipList.md).

**Used by:** [DictionaryPage](./DictionaryPage.md).
