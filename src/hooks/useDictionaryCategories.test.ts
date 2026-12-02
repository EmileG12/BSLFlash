import { waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { supabase } from '../lib/supabase'
import { renderHookWithQueryClient } from '../test/renderHookWithQueryClient'
import { useDictionaryCategories } from './useDictionaryCategories'

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}))

function mockCategories(result: { data?: unknown; error?: unknown }) {
  const order = vi.fn().mockResolvedValue(result)
  const eq = vi.fn().mockReturnValue({ order })
  vi.mocked(supabase.from).mockReturnValue({
    select: vi.fn().mockReturnValue({ eq }),
  } as never)
  return { eq, order }
}

describe('useDictionaryCategories', () => {
  it('starts in a loading state', () => {
    const order = vi.fn().mockReturnValue(new Promise(() => {}))
    vi.mocked(supabase.from).mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ order }) }),
    } as never)

    const { result } = renderHookWithQueryClient(() => useDictionaryCategories())

    expect(result.current.loading).toBe(true)
    expect(result.current.categories).toEqual([])
  })

  it('only requests active categories', async () => {
    const { eq } = mockCategories({
      data: [{ id: 'cat-1', category_name: 'Greetings' }],
      error: null,
    })

    const { result } = renderHookWithQueryClient(() => useDictionaryCategories())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(eq).toHaveBeenCalledWith('is_active', true)
    expect(result.current.categories).toEqual([{ id: 'cat-1', category_name: 'Greetings' }])
  })

  it('sets an error message when the fetch fails', async () => {
    mockCategories({ data: null, error: { message: 'network error' } })

    const { result } = renderHookWithQueryClient(() => useDictionaryCategories())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('network error')
    expect(result.current.categories).toEqual([])
  })
})
