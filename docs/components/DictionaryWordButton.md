# DictionaryWordButton

**Path:** `src/components/DictionaryWordButton.tsx`

**Purpose:** One word in a [DictionaryCategorySection](./DictionaryCategorySection.md). It shows the word text as a button, previews the definition on hover, and opens the word's detail modal on click.

**Props:**

| Prop | Type | Description |
|---|---|---|
| `word` | `DictionaryWord` | The word to show. Only `word.word` (the label) and `word.definition` (the tooltip text) are read here. |
| `onSelect` | `(wordId: string) => void` | Called with `word.id` on click. |

**Key behavior:** Wraps a Radix `Tooltip` around the button, with the definition as the tooltip content. Each button mounts its own `TooltipProvider`. The tooltip previews the definition on desktop hover only. The Radix tooltip does not open on touch, so on mobile a tap goes straight to the detail modal with no intermediate tooltip step. This is a deliberate interaction choice that follows from that tooltip behaviour.

**Depends on:** `Tooltip`, `TooltipContent`, `TooltipProvider`, `TooltipTrigger` from `src/components/ui/tooltip`, the `DictionaryWord` type from [useDictionaryWords](../hooks/useDictionaryWords.md).

**Used by:** [DictionaryCategorySection](./DictionaryCategorySection.md).

**Tested by:** [docs/tests/DictionaryWordButton.md](../tests/DictionaryWordButton.md).
