import { useDictionaryCategories } from '../hooks/useDictionaryCategories'
import { TagChipList } from './TagChipList'

interface DictionaryCategoryChipsProps {
  selectedIds: string[]
  onToggle: (id: string) => void
}

/** Multi-select category chips for the Dictionary page filter -- active categories of both kinds
 * (topic + vocabulary-requirement), AND semantics, same shared TagChipList as TagFilterChips/TagPicker. */
export function DictionaryCategoryChips({ selectedIds, onToggle }: DictionaryCategoryChipsProps) {
  const { categories, loading, error } = useDictionaryCategories()

  return (
    <TagChipList
      heading="Filter by category"
      headingId="dictionary-category-chips-heading"
      tags={categories}
      loading={loading}
      error={error}
      selectedIds={selectedIds}
      onToggle={onToggle}
      errorMessage="Categories unavailable — showing all words"
    />
  )
}
