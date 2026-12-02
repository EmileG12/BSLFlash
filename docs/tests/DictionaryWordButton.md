# DictionaryWordButton.test.tsx

**Path:** `src/components/DictionaryWordButton.test.tsx`
**Tests:** [DictionaryWordButton](../components/DictionaryWordButton.md)

## Coverage

- Clicking the word button calls `onSelect` with the word's id.
- Hovering the button shows the definition in a tooltip.

## Notes

The hover case uses `user.hover` and waits for the definition text to appear, since the Radix tooltip opens after a delay. Nothing tests the touch path, where the tooltip does not open and a tap goes straight to the detail modal. jsdom cannot simulate that, and no browser test exists for this component.
