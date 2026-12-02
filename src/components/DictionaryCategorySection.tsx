import { cn } from '@/lib/utils'
import type { DictionaryWord } from '../hooks/useDictionaryWords'
import { DictionaryWordButton } from './DictionaryWordButton'

interface DictionaryCategorySectionProps {
  heading: string
  words: DictionaryWord[]
  onSelectWord: (wordId: string) => void
  /** Used for the synthetic "Uncategorized" bucket, so it reads as a fallback, not a real category. */
  muted?: boolean
}

/** One category's section of the dictionary: a heading plus every one of its (filtered, sorted)
 * words as a button. Never rendered with an empty word list -- the caller skips those entirely. */
export function DictionaryCategorySection({ heading, words, onSelectWord, muted = false }: DictionaryCategorySectionProps) {
  return (
    <section className="flex flex-col gap-3">
      <h3
        className={cn(
          'border-b border-border pb-2 text-base font-semibold',
          muted ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {heading}
      </h3>
      <div className="flex flex-wrap gap-2.5">
        {words.map((word) => (
          <DictionaryWordButton key={word.id} word={word} onSelect={onSelectWord} />
        ))}
      </div>
    </section>
  )
}
