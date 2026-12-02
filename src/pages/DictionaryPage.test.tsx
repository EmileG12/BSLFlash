import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { supabase } from '../lib/supabase'
import { renderWithQueryClient } from '../test/renderWithQueryClient'
import { DictionaryPage } from './DictionaryPage'

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
    storage: { from: vi.fn() },
  },
}))

const CATEGORIES = [
  { id: 'cat-greetings', category_name: 'Greetings' },
  { id: 'cat-colours', category_name: 'Colours' },
  { id: 'cat-time', category_name: 'Time' },
]

const WORD_ROWS = [
  {
    id: 'word-hello',
    word: 'Hello',
    definition: 'A greeting.',
    word_categories: [{ category_id: 'cat-greetings' }],
    signs: [
      {
        id: 'sign-hello',
        variant_name: 'Standard',
        is_primary: true,
        sign_videos: [{ id: 'video-hello', storage_path: 'hello/standard.mp4', format: 'mp4' }],
      },
    ],
  },
  {
    id: 'word-world',
    word: 'World',
    definition: 'The earth.',
    word_categories: [{ category_id: 'cat-greetings' }],
    signs: [],
  },
  {
    id: 'word-colour',
    word: 'Colour',
    definition: 'A hue.',
    // Belongs to two categories at once -- exercises the AND-intersection filter and the
    // "a word legitimately repeats across every category section it belongs to" rule.
    word_categories: [{ category_id: 'cat-colours' }, { category_id: 'cat-time' }],
    signs: [],
  },
  {
    id: 'word-zebra',
    word: 'Zebra',
    definition: 'A striped animal.',
    word_categories: [],
    signs: [],
  },
]

function mockDictionaryData() {
  vi.mocked(supabase.from).mockImplementation(((table: string) => {
    if (table === 'categories') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({ order: vi.fn().mockResolvedValue({ data: CATEGORIES, error: null }) }),
        }),
      }
    }
    if (table === 'words') {
      return {
        select: vi.fn().mockReturnValue({ order: vi.fn().mockResolvedValue({ data: WORD_ROWS, error: null }) }),
      }
    }
    throw new Error(`Unexpected table: ${table}`)
  }) as never)

  vi.mocked(supabase.storage.from).mockReturnValue({
    getPublicUrl: vi.fn().mockImplementation((storagePath: string) => ({
      data: { publicUrl: `https://example.test/${storagePath}` },
    })),
  } as never)
}

function sectionHeadings() {
  // Scoped to <section> elements, not role=heading generally -- the category filter's
  // "Filter by category" label is also an h3 (shared TagChipList heading), but it isn't
  // one of the dictionary's category sections.
  return screen.getAllByRole('heading', { level: 3 }).filter((heading) => heading.closest('section'))
    .map((heading) => heading.textContent)
}

describe('DictionaryPage', () => {
  beforeEach(() => {
    mockDictionaryData()
  })

  it('renders every category as its own section when no filter is selected, repeating a multi-category word', async () => {
    renderWithQueryClient(<DictionaryPage />)

    await waitFor(() => expect(sectionHeadings()).toEqual(['Greetings', 'Colours', 'Time', 'Uncategorized']))

    const greetings = screen.getByRole('heading', { name: 'Greetings' }).closest('section')!
    expect(within(greetings).getByRole('button', { name: 'Hello' })).toBeInTheDocument()
    expect(within(greetings).getByRole('button', { name: 'World' })).toBeInTheDocument()

    const colours = screen.getByRole('heading', { name: 'Colours' }).closest('section')!
    expect(within(colours).getByRole('button', { name: 'Colour' })).toBeInTheDocument()

    const time = screen.getByRole('heading', { name: 'Time' }).closest('section')!
    expect(within(time).getByRole('button', { name: 'Colour' })).toBeInTheDocument()

    const uncategorized = screen.getByRole('heading', { name: 'Uncategorized' }).closest('section')!
    expect(within(uncategorized).getByRole('button', { name: 'Zebra' })).toBeInTheDocument()
  })

  it('shows only the selected category and narrows it to words matching every selected category', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<DictionaryPage />)
    await waitFor(() => expect(sectionHeadings().length).toBeGreaterThan(0))

    await user.click(screen.getByRole('button', { name: 'Colours' }))

    await waitFor(() => expect(sectionHeadings()).toEqual(['Colours']))
    expect(screen.getByRole('button', { name: 'Colour' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hello' })).not.toBeInTheDocument()
  })

  it('renders every selected category section with the same AND-filtered word set, repeated', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<DictionaryPage />)
    await waitFor(() => expect(sectionHeadings().length).toBeGreaterThan(0))

    await user.click(screen.getByRole('button', { name: 'Colours' }))
    await user.click(screen.getByRole('button', { name: 'Time' }))

    await waitFor(() => expect(sectionHeadings()).toEqual(['Colours', 'Time']))
    expect(screen.getAllByRole('button', { name: 'Colour' })).toHaveLength(2)
  })

  it('narrows words within sections by search text and hides sections left with no matches', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<DictionaryPage />)
    await waitFor(() => expect(sectionHeadings().length).toBeGreaterThan(0))

    await user.type(screen.getByPlaceholderText('Search the dictionary...'), 'hel')

    await waitFor(() => expect(sectionHeadings()).toEqual(['Greetings']))
    expect(screen.getByRole('button', { name: 'Hello' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'World' })).not.toBeInTheDocument()
  })

  it('shows the empty state when search matches nothing anywhere', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<DictionaryPage />)
    await waitFor(() => expect(sectionHeadings().length).toBeGreaterThan(0))

    await user.type(screen.getByPlaceholderText('Search the dictionary...'), 'zzz')

    expect(await screen.findByText('No words match your search.')).toBeInTheDocument()
  })

  it('only reorders words within a section when the sort toggle is flipped, not the section order', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<DictionaryPage />)
    await waitFor(() => expect(sectionHeadings().length).toBeGreaterThan(0))

    await user.click(screen.getByRole('button', { name: /sort a to z/i }))

    await waitFor(() => expect(sectionHeadings()).toEqual(['Greetings', 'Colours', 'Time', 'Uncategorized']))
    const greetings = screen.getByRole('heading', { name: 'Greetings' }).closest('section')!
    const wordNames = within(greetings)
      .getAllByRole('button')
      .map((button) => button.textContent)
    expect(wordNames).toEqual(['World', 'Hello'])
  })

  it('resets search, category filters, and sort together when Clear is clicked', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<DictionaryPage />)
    await waitFor(() => expect(sectionHeadings().length).toBeGreaterThan(0))

    await user.type(screen.getByPlaceholderText('Search the dictionary...'), 'hel')
    await user.click(screen.getByRole('button', { name: 'Clear' }))

    expect(screen.getByPlaceholderText('Search the dictionary...')).toHaveValue('')
    await waitFor(() => expect(sectionHeadings()).toEqual(['Greetings', 'Colours', 'Time', 'Uncategorized']))
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled()
  })

  it('opens a word\'s detail modal with its definition and sign variants on click', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<DictionaryPage />)
    await waitFor(() => expect(sectionHeadings().length).toBeGreaterThan(0))

    await user.click(screen.getByRole('button', { name: 'Hello' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('A greeting.')).toBeInTheDocument()
    expect(within(dialog).getByText('Standard')).toBeInTheDocument()
  })

  it('shows an error message when the fetch fails', async () => {
    vi.mocked(supabase.from).mockImplementation(((table: string) => {
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ order: vi.fn().mockResolvedValue({ data: [], error: null }) }),
          }),
        }
      }
      return {
        select: vi.fn().mockReturnValue({
          order: vi.fn().mockResolvedValue({ data: null, error: { message: 'network error' } }),
        }),
      }
    }) as never)

    renderWithQueryClient(<DictionaryPage />)

    expect(await screen.findByText(/failed to load the dictionary: network error/i)).toBeInTheDocument()
  })
})
