import { useRef, useState } from 'react'
import { Play, VideoOff } from 'lucide-react'
import type { DictionaryVideo } from '../hooks/useDictionaryWords'

interface DictionarySignVideoProps {
  video: DictionaryVideo
  /** Used only for the play button's accessible label, e.g. "Play Standard sign". */
  signLabel: string
}

/** Click-to-play video element for one sign video -- paused/poster by default so a filtered
 * dictionary list with many videos on screen at once stays quiet, not autoplaying. */
export function DictionarySignVideo({ video, signLabel }: DictionarySignVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)

  function handlePlay() {
    setPlaying(true)
    void videoRef.current?.play()
  }

  return (
    <div className="relative w-56 overflow-hidden rounded-md bg-muted">
      <div className="aspect-video">
        <video
          ref={videoRef}
          src={video.url}
          className="size-full object-cover"
          muted
          playsInline
          preload="metadata"
          controls={playing}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
      </div>
      {!playing && (
        <button
          type="button"
          aria-label={`Play ${signLabel} sign`}
          onClick={handlePlay}
          className="absolute inset-0 flex items-center justify-center bg-black/10 transition-colors hover:bg-black/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="flex size-10 items-center justify-center rounded-full bg-brand text-brand-contrast shadow-sm transition-transform motion-safe:hover:scale-105">
            <Play className="size-5 fill-current" />
          </span>
        </button>
      )}
    </div>
  )
}

/** Placeholder for a word/sign with no video uploaded yet, same footprint as a real video. */
export function DictionarySignVideoPlaceholder() {
  return (
    <div className="flex w-56 flex-col items-center justify-center gap-1 rounded-md bg-muted text-muted-foreground aspect-video">
      <VideoOff className="size-5" />
      <span className="text-xs">No video yet</span>
    </div>
  )
}
