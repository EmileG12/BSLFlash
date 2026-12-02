# DictionaryPage.test.tsx

**Path:** `src/pages/DictionaryPage.test.tsx`
**Tests:** [DictionaryPage](../components/DictionaryPage.md)

## Coverage

- With no filter, one section per category with matching words, plus an "Uncategorized" section. A word in two categories ("Colour", in Colours and Time) appears in both.
- Selecting one chip shows only that category's section, with words narrowed to those carrying it.
- Selecting two chips shows both sections, each listing the same AND-filtered set. The shared word appears twice.
- Search narrows words within sections and hides sections left with no matches.
- A search that matches nothing shows the "No words match your search." empty state.
- The sort toggle reorders words within each section (Z–A flips "Greetings" to World, Hello) without changing section order.
- Clear resets search, chips and sort together, and is disabled afterwards.
- Clicking a word opens the detail modal with its definition and its "Standard" sign label.
- A words-query failure shows "Failed to load the dictionary: network error".

## Notes

`../lib/supabase` is mocked with `from` and `storage.from`. `from` dispatches on table name: `categories` returns a `select().eq().order()` chain, `words` returns `select().order()`, and any other table throws. `storage.from(...).getPublicUrl` returns `https://example.test/<storagePath>`. Rendered via [renderWithQueryClient](./renderWithQueryClient.md).

The real [DictionaryCategoryChips](../components/DictionaryCategoryChips.md) and [DictionaryWordDetailModal](../components/DictionaryWordDetailModal.md) are rendered, not mocked. Chip clicks and the modal both go through the page's own wiring.

Section assertions use a `sectionHeadings()` helper that reads `h3` headings only inside `<section>` elements. This excludes the chips' own "Filter by category" heading, which is also an `h3`. The helper is not a general heading query.

No case covers a categories-query failure on its own. The error case mocks only the `words` chain to fail.
