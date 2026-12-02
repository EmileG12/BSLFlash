import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

export interface DictionaryVideo {
  id: string
  url: string
  format: string
}

export interface DictionarySign {
  id: string
  /** "Standard" for the word's primary sign, the sign's own variant_name otherwise. */
  label: string
  videos: DictionaryVideo[]
}

export interface DictionaryWord {
  id: string
  word: string
  definition: string
  categoryIds: string[]
  signs: DictionarySign[]
}

interface DictionaryWordsState {
  words: DictionaryWord[]
  loading: boolean
  error: string | null
}

/**
 * Every word with its full category tag set and every sign variant's full video pool, for the
 * Dictionary page. Unlike useWords (plain id/word/definition for pickers), this resolves each
 * video's playable URL up front since the list renders every video at once.
 *
 * Fetches the whole table in one shot with no pagination, same as useWords -- fine at today's
 * word/video counts, but worth revisiting (virtualized rendering, most likely) if those grow large.
 */
export function useDictionaryWords(): DictionaryWordsState {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dictionaryWords'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('words')
        .select(
          `id, word, definition,
           word_categories(category_id),
           signs(id, variant_name, is_primary, sign_videos(id, storage_path, format))`,
        )
        .order('word')
      if (error) throw new Error(error.message)

      return data.map((row): DictionaryWord => ({
        id: row.id,
        word: row.word,
        definition: row.definition,
        categoryIds: row.word_categories.map((link) => link.category_id),
        signs: row.signs.map((sign) => ({
          id: sign.id,
          label: sign.is_primary ? 'Standard' : sign.variant_name,
          videos: sign.sign_videos.map((video) => ({
            id: video.id,
            url: supabase.storage.from('sign-videos').getPublicUrl(video.storage_path).data.publicUrl,
            format: video.format,
          })),
        })),
      }))
    },
  })

  return { words: data ?? [], loading: isLoading, error: error?.message ?? null }
}
