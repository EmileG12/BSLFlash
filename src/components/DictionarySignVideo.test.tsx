import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DictionarySignVideo, DictionarySignVideoPlaceholder } from './DictionarySignVideo'

const VIDEO = { id: 'video-1', url: 'https://example.test/hello/standard.mp4', format: 'mp4' }

describe('DictionarySignVideo', () => {
  let playSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    // jsdom doesn't implement real media playback -- stub both calls the component makes.
    playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  })

  afterEach(() => {
    playSpy.mockRestore()
  })

  it('starts paused behind a play overlay, with no native controls', () => {
    render(<DictionarySignVideo video={VIDEO} signLabel="Standard" />)

    expect(screen.getByRole('button', { name: 'Play Standard sign' })).toBeInTheDocument()
    expect(document.querySelector('video')).not.toHaveAttribute('controls')
  })

  it('plays and shows native controls once the overlay is clicked', async () => {
    const user = userEvent.setup()
    render(<DictionarySignVideo video={VIDEO} signLabel="Standard" />)

    await user.click(screen.getByRole('button', { name: 'Play Standard sign' }))

    expect(playSpy).toHaveBeenCalledTimes(1)
    expect(document.querySelector('video')).toHaveAttribute('controls')
    expect(screen.queryByRole('button', { name: 'Play Standard sign' })).not.toBeInTheDocument()
  })

  it('brings the play overlay back once the video ends', async () => {
    const user = userEvent.setup()
    render(<DictionarySignVideo video={VIDEO} signLabel="Standard" />)
    await user.click(screen.getByRole('button', { name: 'Play Standard sign' }))

    document.querySelector('video')!.dispatchEvent(new Event('ended'))

    expect(await screen.findByRole('button', { name: 'Play Standard sign' })).toBeInTheDocument()
  })
})

describe('DictionarySignVideoPlaceholder', () => {
  it('shows a "no video yet" message', () => {
    render(<DictionarySignVideoPlaceholder />)

    expect(screen.getByText('No video yet')).toBeInTheDocument()
  })
})
