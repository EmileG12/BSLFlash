# useDictionaryCategories

**Path:** `src/hooks/useDictionaryCategories.ts`
**Signature:** `useDictionaryCategories(): { categories: DictionaryCategory[]; loading: boolean; error: string | null }`

```ts
interface DictionaryCategory { id: string; category_name: string }
```

**Purpose:** The active categories of both kinds (topic and vocabulary-requirement) as one flat list, for [DictionaryPage](../components/DictionaryPage.md) and its [DictionaryCategoryChips](../components/DictionaryCategoryChips.md) filter row.

**Behavior:** Backed by React Query under key `['categories', 'dictionaryFilter']`. The query reads `id, category_name` from [`categories`](../db-schema/categories.md) where `is_active` is true, ordered by `category_name`. It applies the same visibility rule as [useCategories](./useCategories.md) but without that hook's vocabulary split or words-count join. Because there is no words-count join, categories with no words are returned. The page hides their sections in the unfiltered view.

**Used by:** [DictionaryPage](../components/DictionaryPage.md), [DictionaryCategoryChips](../components/DictionaryCategoryChips.md). Both call the hook under the same key, so they share one cache entry.

**Tested by:** [docs/tests/useDictionaryCategories.md](../tests/useDictionaryCategories.md).
