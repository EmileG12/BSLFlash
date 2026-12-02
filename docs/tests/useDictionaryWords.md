# useDictionaryWords.test.ts

**Path:** `src/hooks/useDictionaryWords.test.ts`
**Tests:** [useDictionaryWords](../hooks/useDictionaryWords.md)

## Coverage

- Starts in a loading state with an empty `words` list.
- Labels the primary sign "Standard" and keeps a non-primary variant's own `variant_name`. Each video's `url` comes from the storage public URL.
- A word with no categories and no signs is returned intact, with `categoryIds: []` and `signs: []`, rather than dropped.
- A Postgres error sets `error` to the message and leaves `words` empty.

## Notes

`../lib/supabase` is mocked with `from` returning a `select().order()` chain, and `storage.from` returning `getPublicUrl`. The mocked `getPublicUrl` returns `https://example.test/<storagePath>`. Rendered via [renderHookWithQueryClient](./renderHookWithQueryClient.md).
