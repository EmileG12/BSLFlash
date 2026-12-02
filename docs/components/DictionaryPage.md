# DictionaryPage

**Path:** `src/pages/DictionaryPage.tsx`
**Route:** `/dictionary` (authenticated, inside [AppLayout](./AppLayout.md), a sibling of `/browse-decks`). Reached via the "Dictionary" link in [NavBar](./NavBar.md) and [MobileNavSheet](./MobileNavSheet.md).

**Purpose:** Searchable list of every word, organised into category sections, each word shown as a button. Clicking a word opens its definition and sign videos in [DictionaryWordDetailModal](./DictionaryWordDetailModal.md).

**Props:** None. All state is local to the page.

**Key behavior:**

The page holds four pieces of state: `search`, `selectedCategoryIds`, `sortDescending` and `selectedWordId`. The visible sections are a `useMemo` over the words and categories, filtered by the search and chips and sorted by the toggle.

- **Search** is trimmed and matched case-insensitively as a substring of the word text only. The definition is not searched.
- **No chips selected:** one section per active category that has at least one matching word, in the order [useDictionaryCategories](../hooks/useDictionaryCategories.md) returns them (`category_name`). A category with no matching words gets no section. Matching words with no category at all form a muted "Uncategorized" section, appended last and only when non-empty. A word in several categories appears once in each of those sections, so the word counts across sections exceed the number of distinct words.
- **One or more chips selected (AND):** a word matches only if it carries every selected category. The matching words form a single list. One section is rendered per selected category, in selection order, each headed by that category's name, and each containing the same full matching list. With two chips selected, the same words appear under two headings. If the matching list is empty, no sections render at all and the page shows the "No words match your search." empty state. Sections are never rendered empty, and "Uncategorized" never appears in this mode.
- **Sort:** A–Z by `localeCompare` on the word. The Z–A toggle reverses the same list, and applies to every section.
- **Clear** resets search, chips and sort. It is disabled when none of them is set.
- **Modal:** clicking a word sets `selectedWordId`. The modal's word is looked up by id from the live list, and closing the modal clears the id.

Chips are rendered by [DictionaryCategoryChips](./DictionaryCategoryChips.md) above the list. Each section is a [DictionaryCategorySection](./DictionaryCategorySection.md).

Page-level states:

- **Loading:** three skeleton blocks, with an `sr-only` "Loading dictionary…" announcement.
- **Error:** `wordsError ?? categoriesError` replaces the entire list with "Failed to load the dictionary: {message}". This applies to a categories failure too, so the page's list is replaced even though the chips show their own note.
- **Empty:** "No words match your search."

**Depends on:** [useDictionaryWords](../hooks/useDictionaryWords.md), [useDictionaryCategories](../hooks/useDictionaryCategories.md), [DictionaryCategoryChips](./DictionaryCategoryChips.md), [DictionaryCategorySection](./DictionaryCategorySection.md), [DictionaryWordDetailModal](./DictionaryWordDetailModal.md), `Card`/`Button`/`InputGroup` from `src/components/ui/`, `lucide-react` icons.

**Used by:** The `/dictionary` route in `src/App.tsx`.

**Tested by:** [docs/tests/DictionaryPage.md](../tests/DictionaryPage.md).
