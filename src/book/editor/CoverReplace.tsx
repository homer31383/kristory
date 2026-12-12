import { Suspense, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { lazyRetry } from '../../lib/lazyRetry'
import { photoThumbUrl } from '../../lib/helpers'
import { useUpdateBook } from '../../hooks/useBooks'
import { useUser } from '../../hooks/useUser'
import { coverLook, coverPhotos, storedLook } from '../cover'
import { bookPhotoAsPhoto, type BookPhoto, type ItemView } from '../model'
import { addPhotoFile, addedLine } from '../replaceUpload'
import type { Book, BookCoverChoice, BookPhotoRow } from '../../types'
import { Section, smallButton } from './parts'
import type { PanelUndo } from './panelUndo'

const ReplacePicker = lazyRetry(() => import('./ReplacePicker'))

type Side = 'front' | 'back'
const ID_KEY = { front: 'photo_id', back: 'back_photo_id' } as const
const SIDE_LABEL = { front: 'Front cover', back: 'Back cover' } as const

/**
 * Replace photo for the cover photos (Book wording, a tap on a cover): each
 * cover's photo replaced from the book or uploaded (the import's path,
 * replaceUpload.ts), or the two swapped. A new photo starts centered and
 * keeps the cover's strength; "No photo" is turned off. Saved at once to
 * book_books.cover_choice with an 8 second Undo; like the rest of Book
 * wording it belongs to the whole book, so Revert page edits does not cover
 * it. Cover style B prints the photo faint as designed; style A only once its strength is raised (Cover look, CoverLook.tsx).
 */
export function CoverReplace({
  book,
  views,
  photoById,
  bookPhotos,
  trayIds,
  onUndoable,
}: {
  book: Book
  views: ItemView[]
  photoById: Map<string, BookPhoto>
  bookPhotos: BookPhotoRow[]
  trayIds: Set<string>
  onUndoable?: (undo: PanelUndo) => void
}) {
  const update = useUpdateBook()
  const queryClient = useQueryClient()
  const { user } = useUser()
  const [picking, setPicking] = useState<Side | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const uploadSide = useRef<Side>('front')
  const value: BookCoverChoice = useMemo(() => book.cover_choice ?? {}, [book.cover_choice])
  const resolved = coverPhotos(value, views, photoById)
  const styleA = (value.style ?? 'b') === 'a'

  const save = async (next: BookCoverChoice, message: string) => {
    const before = value
    await update.mutateAsync({ id: book.id, patch: { cover_choice: next } })
    setNote({ text: message })
    onUndoable?.({ message, run: () => void update.mutateAsync({ id: book.id, patch: { cover_choice: before } }) })
  }
  const lookFor = (side: Side) => storedLook({ ...coverLook(value[side]), focalX: 0.5, focalY: 0.5, none: false })
  const replace = (side: Side, photo: BookPhoto, prefix = '') =>
    save({ ...value, [ID_KEY[side]]: photo.id, [side]: lookFor(side) }, `${prefix}${SIDE_LABEL[side]} photo replaced.`).catch((e) =>
      setNote({ text: `Could not save: ${(e as Error).message}`, error: true }),
    )
  const swap = () => {
    const f = resolved.front
    const b = resolved.back
    if (!f || !b) return
    void save(
      { ...value, photo_id: b.id, back_photo_id: f.id, front: value.back, back: value.front },
      'Front and back cover photos swapped.',
    ).catch((e) => setNote({ text: `Could not save: ${(e as Error).message}`, error: true }))
  }
  const upload = async (file: File) => {
    const side = uploadSide.current
    setBusy(true)
    setNote({ text: 'Uploading...' })
    try {
      const added = await addPhotoFile(book, file, user?.id ?? null)
      await queryClient.invalidateQueries({ queryKey: ['book-photos', book.id] })
      if (added.faces !== 'off') await queryClient.invalidateQueries({ queryKey: ['book-photo-faces'] })
      await replace(side, bookPhotoAsPhoto(added.row), `${addedLine(added)} `)
    } catch (e) {
      setNote({ text: `Could not upload: ${e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e)}`, error: true })
    } finally {
      setBusy(false)
    }
  }

  const tap = { minHeight: 44 }
  return (
    <Section title="Cover photos" name="cover-photos">
      {styleA && (
        <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
          Cover style A prints no photo as designed; raise its photo strength in Cover look below to show these.
        </p>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        data-cover-file
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void upload(f)
        }}
      />
      <div className="grid gap-3">
        {(['front', 'back'] as const).map((side) => {
          const photo = resolved[side]
          const auto = side === 'front' ? resolved.autoFront : resolved.autoBack
          const none = coverLook(value[side]).none
          return (
            <div key={side} data-cover-side={side}>
              <div className="flex items-center gap-2 mb-1.5">
                {photo ? (
                  <img src={photoThumbUrl(photo)} alt="" className="rounded object-cover" style={{ width: 56, height: 56 }} />
                ) : (
                  <div className="rounded border" style={{ width: 56, height: 56, borderColor: 'var(--border-card)' }} />
                )}
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{SIDE_LABEL[side]}</div>
                  {none ? 'No photo' : auto ? 'Automatic' : 'Chosen'}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  className={smallButton}
                  style={{ ...tap, borderColor: picking === side ? 'var(--accent)' : 'var(--border-card)', color: picking === side ? 'var(--accent)' : 'var(--text-primary)' }}
                  onClick={() => setPicking(picking === side ? null : side)}
                  disabled={busy}
                  aria-expanded={picking === side}
                  data-cover-choose={side}
                >
                  {picking === side ? 'Close the photos' : 'Choose from the book'}
                </button>
                <button
                  className={smallButton}
                  style={{ ...tap, borderColor: 'var(--border-card)' }}
                  disabled={busy}
                  onClick={() => {
                    uploadSide.current = side
                    fileRef.current?.click()
                  }}
                  data-cover-upload={side}
                >
                  Upload a photo
                </button>
              </div>
              {picking === side && (
                <Suspense fallback={<p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>Loading the photos...</p>}>
                  <ReplacePicker
                    day={book.date_from}
                    views={views}
                    bookPhotos={bookPhotos}
                    trayIds={trayIds}
                    usedOn={new Map(photo ? [[photo.id, 'cover']] : [])}
                    blocked={new Map(photo ? [[photo.id, 'This is the photo on this cover now.']] : [])}
                    onPick={(p) => {
                      setPicking(null)
                      void replace(side, p)
                    }}
                  />
                </Suspense>
              )}
            </div>
          )
        })}
        <button
          className={smallButton}
          style={{ ...tap, borderColor: 'var(--border-card)' }}
          onClick={swap}
          disabled={busy || !resolved.front || !resolved.back || resolved.front.id === resolved.back.id}
          data-cover-swap
        >
          Swap front and back photos
        </button>
      </div>
      {note && (
        <p className="text-[11px] mt-2" style={{ color: note.error ? '#B23A35' : 'var(--text-secondary)' }} data-cover-note>
          {note.text}
        </p>
      )}
    </Section>
  )
}
