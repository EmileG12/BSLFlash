import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { DictionaryWord } from '../hooks/useDictionaryWords'

interface DictionaryWordButtonProps {
  word: DictionaryWord
  onSelect: (wordId: string) => void
}

/** One word in a category section -- hovering (desktop) previews its definition via tooltip;
 * clicking (or tapping, which doesn't trigger the hover tooltip) opens its full detail modal. */
export function DictionaryWordButton({ word, onSelect }: DictionaryWordButtonProps) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => onSelect(word.id)}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-l-2 border-border bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:border-l-brand hover:bg-brand-muted hover:text-brand focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:translate-y-px"
          >
            {word.word}
          </button>
        </TooltipTrigger>
        <TooltipContent>{word.definition}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
