# useDictionaryCategories.test.ts

**Path:** `src/hooks/useDictionaryCategories.test.ts`
**Tests:** [useDictionaryCategories](../hooks/useDictionaryCategories.md)

## Coverage

- Starts in a loading state with an empty `categories` list.
- Requests only active categories, by asserting `eq('is_active', true)`, and returns the rows.
- A Postgres error sets `error` to the message and leaves `categories` empty.

## Notes

`../lib/supabase` is mocked with `from` returning a `select().eq().order()` chain. The `eq` spy is returned from the helper so the active-only filter can be asserted directly. Rendered via [renderHookWithQueryClient](./renderHookWithQueryClient.md).
