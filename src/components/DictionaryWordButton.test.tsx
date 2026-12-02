import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DictionaryWordButton } from './DictionaryWordButton'

const WORD = {
  id: 'word-1',
  word: 'Hello',
  definition: 'A greeting.',
  categoryIds: [],
  signs: [],
}

describe('DictionaryWordButton', () => {
  it('calls onSelect with the word id when clicked', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<DictionaryWordButton word={WORD} onSelect={onSelect} />)

    await user.click(screen.getByRole('button', { name: 'Hello' }))

    expect(onSelect).toHaveBeenCalledWith('word-1')
  })

  it('shows the definition in a tooltip on hover', async () => {
    const user = userEvent.setup()
    render(<DictionaryWordButton word={WORD} onSelect={vi.fn()} />)

    await user.hover(screen.getByRole('button', { name: 'Hello' }))

    expect(await screen.findByText('A greeting.')).toBeInTheDocument()
  })
})
