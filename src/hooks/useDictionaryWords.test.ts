import { waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { supabase } from '../lib/supabase'
import { renderHookWithQueryClient } from '../test/renderHookWithQueryClient'
import { useDictionaryWords } from './useDictionaryWords'

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
    storage: { from: vi.fn() },
  },
}))

function mockWords(result: { data?: unknown; error?: unknown }) {
  vi.mocked(supabase.from).mockReturnValue({
    select: vi.fn().mockReturnValue({
      order: vi.fn().mockResolvedValue(result),
    }),
  } as never)
}

function mockPublicUrl(buildUrl: (storagePath: string) => string) {
  vi.mocked(supabase.storage.from).mockReturnValue({
    getPublicUrl: vi.fn().mockImplementation((storagePath: string) => ({
      data: { publicUrl: buildUrl(storagePath) },
    })),
  } as never)
}

describe('useDictionaryWords', () => {
  it('starts in a loading state', () => {
    vi.mocked(supabase.from).mockReturnValue({
      select: vi.fn().mockReturnValue({
        order: vi.fn().mockReturnValue(new Promise(() => {})),
      }),
    } as never)

    const { result } = renderHookWithQueryClient(() => useDictionaryWords())

    expect(result.current.loading).toBe(true)
    expect(result.current.words).toEqual([])
  })

  it('labels the primary sign "Standard" and keeps other variants\' own names', async () => {
    mockPublicUrl((storagePath) => `https://example.test/${storagePath}`)
    mockWords({
      data: [
        {
          id: 'word-1',
          word: 'Hello',
          definition: 'A greeting.',
          word_categories: [{ category_id: 'cat-1' }],
          signs: [
            {
              id: 'sign-1',
              variant_name: 'Standard',
              is_primary: true,
              sign_videos: [{ id: 'video-1', storage_path: 'hello/standard.mp4', format: 'mp4' }],
            },
            {
              id: 'sign-2',
              variant_name: 'Scottish',
              is_primary: false,
              sign_videos: [{ id: 'video-2', storage_path: 'hello/scottish.mp4', format: 'mp4' }],
            },
          ],
        },
      ],
      error: null,
    })

    const { result } = renderHookWithQueryClient(() => useDictionaryWords())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.words).toEqual([
      {
        id: 'word-1',
        word: 'Hello',
        definition: 'A greeting.',
        categoryIds: ['cat-1'],
        signs: [
          {
            id: 'sign-1',
            label: 'Standard',
            videos: [{ id: 'video-1', url: 'https://example.test/hello/standard.mp4', format: 'mp4' }],
          },
          {
            id: 'sign-2',
            label: 'Scottish',
            videos: [{ id: 'video-2', url: 'https://example.test/hello/scottish.mp4', format: 'mp4' }],
          },
        ],
      },
    ])
  })

  it('returns a word with no categories and no signs intact rather than dropping it', async () => {
    mockWords({
      data: [{ id: 'word-2', word: 'Colour', definition: 'A hue.', word_categories: [], signs: [] }],
      error: null,
    })

    const { result } = renderHookWithQueryClient(() => useDictionaryWords())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.words).toEqual([
      { id: 'word-2', word: 'Colour', definition: 'A hue.', categoryIds: [], signs: [] },
    ])
  })

  it('sets an error message when the fetch fails', async () => {
    mockWords({ data: null, error: { message: 'network error' } })

    const { result } = renderHookWithQueryClient(() => useDictionaryWords())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('network error')
    expect(result.current.words).toEqual([])
  })
})
