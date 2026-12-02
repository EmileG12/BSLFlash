import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { ArrowDownAZ, ArrowDownZA, CircleAlert, Inbox, RotateCcw, Search } from 'lucide-react'
import { useDictionaryWords, type DictionaryWord } from '../hooks/useDictionaryWords'
import { useDictionaryCategories, type DictionaryCategory } from '../hooks/useDictionaryCategories'
import { DictionaryCategoryChips } from '../components/DictionaryCategoryChips'
import { DictionaryCategorySection } from '../components/DictionaryCategorySection'
import { DictionaryWordDetailModal } from '../components/DictionaryWordDetailModal'

const UNCATEGORIZED_ID = 'uncategorized'

interface VisibleSection {
  id: string
  heading: string
  words: DictionaryWord[]
  muted?: boolean
}

export function DictionaryPage() {
  const [search, setSearch] = useState('')
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([])
  const [sortDescending, setSortDescending] = useState(false)
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null)
  const { words, loading: wordsLoading, error: wordsError } = useDictionaryWords()
  const { categories, loading: categoriesLoading, error: categoriesError } = useDictionaryCategories()

  const isDirty = search !== '' || selectedCategoryIds.length > 0 || sortDescending

  function toggleCategory(id: string) {
    setSelectedCategoryIds((previous) =>
      previous.includes(id) ? previous.filter((existing) => existing !== id) : [...previous, id],
    )
  }

  function handleClear() {
    setSearch('')
    setSelectedCategoryIds([])
    setSortDescending(false)
  }

  const sections: VisibleSection[] = useMemo(() => {
    const sortWords = (list: DictionaryWord[]) => {
      const sorted = [...list].sort((a, b) => a.word.localeCompare(b.word))
      return sortDescending ? sorted.reverse() : sorted
    }

    const normalizedSearch = search.trim().toLowerCase()
    const matchesSearch = (word: DictionaryWord) =>
      normalizedSearch === '' || word.word.toLowerCase().includes(normalizedSearch)

    if (selectedCategoryIds.length > 0) {
      const matchingWords = sortWords(
        words.filter(
          (word) => matchesSearch(word) && selectedCategoryIds.every((id) => word.categoryIds.includes(id)),
        ),
      )
      if (matchingWords.length === 0) return []

      return selectedCategoryIds
        .map((id) => categories.find((category) => category.id === id))
        .filter((category): category is DictionaryCategory => category !== undefined)
        .map((category) => ({ id: category.id, heading: category.category_name, words: matchingWords }))
    }

    const categorySections: VisibleSection[] = categories
      .map((category) => ({
        id: category.id,
        heading: category.category_name,
        words: sortWords(words.filter((word) => matchesSearch(word) && word.categoryIds.includes(category.id))),
      }))
      .filter((section) => section.words.length > 0)

    const uncategorizedWords = sortWords(
      words.filter((word) => matchesSearch(word) && word.categoryIds.length === 0),
    )
    if (uncategorizedWords.length > 0) {
      categorySections.push({
        id: UNCATEGORIZED_ID,
        heading: 'Uncategorized',
        words: uncategorizedWords,
        muted: true,
      })
    }

    return categorySections
    // sortWords closes over sortDescending, so it must stay a dependency even though it isn't called directly here.
  }, [words, categories, search, selectedCategoryIds, sortDescending])

  const selectedWord = words.find((word) => word.id === selectedWordId) ?? null
  const loading = wordsLoading || categoriesLoading
  const error = wordsError ?? categoriesError

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Dictionary</CardTitle>
          <p className="text-sm text-muted-foreground">
            Browse BSL signs by category, or search for a word to see its definition and video.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <InputGroup className="sm:flex-1">
                <InputGroupAddon align="inline-start">
                  <Search aria-hidden="true" />
                </InputGroupAddon>
                <InputGroupInput
                  placeholder="Search the dictionary..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </InputGroup>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={sortDescending ? 'Sort Z to A' : 'Sort A to Z'}
                aria-pressed={sortDescending}
                onClick={() => setSortDescending((value) => !value)}
                className="h-11 gap-1.5 px-3"
              >
                {sortDescending ? <ArrowDownZA className="size-4" /> : <ArrowDownAZ className="size-4" />}
                {sortDescending ? 'Z–A' : 'A–Z'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClear}
                disabled={!isDirty}
                className="h-11 gap-1.5 px-3"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
                Clear
              </Button>
            </div>

            <DictionaryCategoryChips selectedIds={selectedCategoryIds} onToggle={toggleCategory} />
          </div>

          {loading ? (
            <div aria-hidden="true" className="flex flex-col gap-2">
              <span className="sr-only">Loading dictionary…</span>
              {[0, 1, 2].map((placeholder) => (
                <div key={placeholder} className="h-20 rounded-lg bg-muted motion-safe:animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <p className="flex items-center gap-2 text-sm text-destructive">
              <CircleAlert className="size-4" />
              Failed to load the dictionary: {error}
            </p>
          ) : sections.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-sm text-muted-foreground">
              <Inbox className="size-6" />
              <p>No words match your search.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-8">
              {sections.map((section) => (
                <DictionaryCategorySection
                  key={section.id}
                  heading={section.heading}
                  words={section.words}
                  onSelectWord={setSelectedWordId}
                  muted={section.muted}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <DictionaryWordDetailModal word={selectedWord} onClose={() => setSelectedWordId(null)} />
    </div>
  )
}
