import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

export interface DictionaryCategory {
  id: string
  category_name: string
}

interface DictionaryCategoriesState {
  categories: DictionaryCategory[]
  loading: boolean
  error: string | null
}

/**
 * Active categories of both kinds (topic and vocabulary-requirement), for the Dictionary page's
 * filter chips -- same visibility rule as useCategories (is_active only), but without that hook's
 * single-vocabulary-flag split or words-count join, since the filter needs one flat list of both.
 */
export function useDictionaryCategories(): DictionaryCategoriesState {
  const { data, isLoading, error } = useQuery({
    queryKey: ['categories', 'dictionaryFilter'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('categories')
        .select('id, category_name')
        .eq('is_active', true)
        .order('category_name')
      if (error) throw new Error(error.message)
      return data
    },
  })

  return { categories: data ?? [], loading: isLoading, error: error?.message ?? null }
}
