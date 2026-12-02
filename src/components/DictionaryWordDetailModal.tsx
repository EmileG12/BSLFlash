import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { DictionaryWord } from '../hooks/useDictionaryWords'
import { DictionarySignVideo, DictionarySignVideoPlaceholder } from './DictionarySignVideo'

interface DictionaryWordDetailModalProps {
  word: DictionaryWord | null
  onClose: () => void
}

/** Full sign detail for one word -- opened from a DictionaryWordButton. Same content the flat
 * dictionary list used to show inline (definition, then every sign variant labelled with its
 * video(s)), just moved into a modal now that the page is organized by category instead. */
export function DictionaryWordDetailModal({ word, onClose }: DictionaryWordDetailModalProps) {
  return (
    <Dialog open={word !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
        {word && (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl">{word.word}</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">{word.definition}</DialogDescription>
            </DialogHeader>

            {word.signs.length === 0 ? (
              <DictionarySignVideoPlaceholder />
            ) : (
              <div className="flex flex-col gap-4">
                {word.signs.map((sign) => (
                  <div key={sign.id} className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">{sign.label}</span>
                    <div className="flex flex-wrap gap-2">
                      {sign.videos.length === 0 ? (
                        <DictionarySignVideoPlaceholder />
                      ) : (
                        sign.videos.map((video) => (
                          <DictionarySignVideo key={video.id} video={video} signLabel={sign.label} />
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
