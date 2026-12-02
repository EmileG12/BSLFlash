# useDictionaryWords

**Path:** `src/hooks/useDictionaryWords.ts`
**Signature:** `useDictionaryWords(): { words: DictionaryWord[]; loading: boolean; error: string | null }`

```ts
interface DictionaryVideo { id: string; url: string; format: string }
interface DictionarySign { id: string; label: string; videos: DictionaryVideo[] }
interface DictionaryWord { id: string; word: string; definition: string; categoryIds: string[]; signs: DictionarySign[] }
```

**Purpose:** Every word with its category ids, every sign variant, and each variant's full video pool, for [DictionaryPage](../components/DictionaryPage.md). Unlike [useWords](./useWords.md) (which returns only `id`, `word` and `definition` for pickers), this hook resolves each video's playable URL up front, because the page renders every video.

**Behavior:** Backed by React Query under key `['dictionaryWords']`. One query reads [`words`](../db-schema/words.md) ordered by `word`, with embedded [`word_categories`](../db-schema/word_categories.md) (`category_id`) and [`signs`](../db-schema/signs.md) with their [`sign_videos`](../db-schema/sign_videos.md) (`id`, `storage_path`, `format`). A Postgres error is thrown so React Query reports it as `error`.

Each sign's `label` is `"Standard"` when `is_primary` is true, and the sign's `variant_name` otherwise. Each video's `url` is the public URL of its `storage_path` in the [`sign-videos`](../storage/sign-videos.md) bucket.

The whole table is fetched in one query with no pagination. This is known tech debt, accepted for now. The JSDoc names virtualized rendering as the likely fix if counts grow.

**Used by:** [DictionaryPage](../components/DictionaryPage.md).

**Tested by:** [docs/tests/useDictionaryWords.md](../tests/useDictionaryWords.md).
