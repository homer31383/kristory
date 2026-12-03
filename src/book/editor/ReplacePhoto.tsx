import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { lazyRetry } from '../../lib/lazyRetry'
import { photoThumbUrl } from '../../lib/helpers'
import { ensurePhotoSize, invalidateBookPhotos } from '../../hooks/useBooks'
import { useUser } from '../../hooks/useUser'
import { useBookAudiences } from '../../hooks/useBookAudiences'
import { photoAudiences, tagsByPhoto } from '../audiences'
import { bookPhotoAsPhoto, isBookPhotoId, type BookPhoto, type ItemView } from '../model'
import type { BookPage, Pagination } from '../paginate'
import { groupOf, type CombinedGroup } from '../combine'
import { combineAfterReplace, keepingLayout, replaceInItem, replaceSummary, swapInItem, swapProblem, type ReplaceResult } from '../replacePhoto'
import { addPhotoFile, addedLine } from '../replaceUpload'
import type { Book, BookItem, BookPhotoRow } from '../../types'
import { Section, smallButton } from './parts'
import type { ItemDraft } from './useItemDraft'
import type { PanelUndo } from './panelUndo'

const ReplacePicker = lazyRetry(() => import('./ReplacePicker'))

/** Swap waiting for its second photo: the Preview sends the next tap on a photo here. */
export interface SwapMode {
  itemId: string
  from: string
  /** The page's other photos, outlined on the page while waiting. */
  ids: string[]
  pick: (photoId: string, itemId: string) => void
}

type Mode = null | 'choose' | 'swap'

/**
 * "Replace photo" for the selected photo (src/book/replacePhoto.ts): Choose
 * from the book, Upload a photo (the import's path, replaceUpload.ts)
 * or Swap with another photo on this page (tap it on the page, or below).
 * The slot keeps its place, size, page and layout (an automatic layout that
 * would change with the new photo's shape is kept as picked, as Lock does);
 * the new photo comes with its own values. The old photo goes to the photo
 * tray (or back to its day) and the Left out area. Audience tags belong to
 * a photo, so the replacement does not get the old one's. Each change is a
 * draft edit with an 8 second Undo outside the panel, and Revert page edits
 * lists it ("Replaced photo", "Swapped photos"). Only book_items is written
 * here (an upload adds a book_photos row and its files).
 */
export function ReplacePhoto({
  book,
  itemId,
  draft,
  views,
  page,
  selectedId,
  pagination,
  photoById,
  bookPhotos,
  day,
  paginateWith,
  onSelect,
  onUndoable,
  onSwapMode,
}: {
  book: Book
  itemId: string
  draft: ItemDraft
  views: ItemView[]
  /** The selected photo's page. */
  page: BookPage | undefined
  selectedId: string | null
  pagination: Pagination | null
  photoById: Map<string, BookPhoto>
  bookPhotos: BookPhotoRow[]
  /** The page's day. */
  day: string | null
  paginateWith: (item: BookItem | BookItem[]) => Pagination | null
  onSelect: (photoId: string) => void
  onUndoable: (undo: PanelUndo) => void
  /** Arms or clears swap mode in the Preview (taps on the page go to it). */
  onSwapMode?: (mode: SwapMode | null) => void
}) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  const aud = useBookAudiences(book.id)
  const [mode, setMode] = useState<Mode>(null)
  const [confirm, setConfirm] = useState<{ photo: BookPhoto; where: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const saved = draft.saved
  const current = draft.current
  const items = useMemo(() => draft.itemsQ.data ?? [], [draft.itemsQ.data])

  // Where each photo prints now (page numbers), and the book photos no item uses (the tray).
  const usedOn = useMemo(() => {
    const out = new Map<string, string>()
    for (const p of pagination?.pages ?? []) for (const id of p.photoIds) if (!out.has(id)) out.set(id, `p. ${p.number}`)
    return out
  }, [pagination])
  const trayIds = useMemo(() => {
    const used = new Set(items.flatMap((i) => (i.id === itemId ? current?.photo_ids ?? [] : i.photo_ids ?? []).map((s) => s.photo_id)))
    return new Set(bookPhotos.filter((r) => !r.left_out).map((r) => `b:${r.id}`).filter((k) => !used.has(k)))
  }, [items, bookPhotos, itemId, current])

  // A new selection, item or page ends a pending swap or picker.
  const handler = useRef<(photoId: string, itemId: string) => void>(() => {})
  useEffect(() => {
    setMode(null)
    setConfirm(null)
    setNote(null)
  }, [selectedId, itemId])
  useEffect(() => {
    if (mode === 'swap' && selectedId && page) {
      onSwapMode?.({ itemId, from: selectedId, ids: page.photoIds.filter((id) => id !== selectedId), pick: (id, it) => handler.current(id, it) })
    } else onSwapMode?.(null)
  }, [mode, selectedId, page, itemId, onSwapMode])
  useEffect(() => () => onSwapMode?.(null), [onSwapMode])

  if (!saved || !current || !selectedId) return null
  const item: BookItem = { ...saved, ...current }
  const combined = page?.layout === 'combined-days'
  const state = pagination?.layoutsByItem.get(itemId)
  const position = page ? page.photoIds.indexOf(selectedId) + 1 : 0
  const others = page ? page.photoIds.filter((id) => id !== selectedId) : []
  const tags = tagsByPhoto(aud.photoTags)
  const tagNames = (key: string) => photoAudiences(key, tags, aud.audiences).map((a) => a.name)

  const keepLayout = (run: (f: BookItem) => ReplaceResult, findId: string) => keepingLayout(item, page, state, paginateWith, run, findId)

  const beforeOf = (patch: Partial<BookItem>): Partial<BookItem> => {
    const out: Partial<BookItem> = {}
    for (const k of Object.keys(patch) as (keyof BookItem)[]) (out as Record<string, unknown>)[k] = item[k]
    return out
  }

  /** Writes a change through the draft, and the combined group's lead when its picked photos follow (051). */
  const commit = (patch: Partial<BookItem>, lead: { id: string; combine: BookItem['combine'] } | null, message: string, select: string) => {
    const before = beforeOf(patch)
    const leadRow = lead ? items.find((i) => i.id === lead.id) : undefined
    const leadBefore = leadRow ? leadRow.combine : null
    draft.edit((f) => ({ ...f, ...patch }))
    if (lead && leadRow) void draft.writeOther([lead.id], { combine: lead.combine }).catch(() => {})
    onSelect(select)
    onUndoable({
      message,
      run: async ({ draft: d, editingId }) => {
        if (editingId === itemId && d.current) d.edit((f) => ({ ...f, ...before }))
        else d.updateItems.mutate({ ids: [itemId], patch: before })
        if (lead && leadRow) await d.updateItems.mutateAsync({ ids: [lead.id], patch: { combine: leadBefore } })
      },
    })
  }

  const doReplace = (photo: BookPhoto, uploaded: string | null = null) => {
    setConfirm(null)
    const r = keepLayout((f) => replaceInItem(f, selectedId, photo.id), photo.id)
    if (!r.ok) {
      setNote({ text: r.reason, error: true })
      return
    }
    // Combined days (051): the page's photos picked by hand follow the new photo.
    const group: CombinedGroup | null = combined ? groupOf(pagination?.combined, itemId) : null
    const leadRow = group ? (group.lead === itemId ? item : items.find((i) => i.id === group.lead)) : undefined
    const nextCombine = leadRow ? combineAfterReplace(leadRow.combine, itemId, selectedId, photo.id) : null
    const patch = { ...r.patch }
    let lead: { id: string; combine: BookItem['combine'] } | null = null
    if (nextCombine && group) {
      if (group.lead === itemId) patch.combine = nextCombine
      else lead = { id: group.lead, combine: nextCombine }
    }
    const elsewhere = usedOn.has(photo.id)
    const line = replaceSummary({ oldTags: tagNames(selectedId), newTags: tagNames(photo.id), book: isBookPhotoId(selectedId), elsewhere })
    commit(patch, lead, uploaded ? `${uploaded} ${line}` : line, photo.id)
    setMode(null)
    setNote({ text: uploaded ? `${uploaded} ${line}` : line })
    if (!isBookPhotoId(photo.id) && (!photo.width || !photo.height)) ensurePhotoSize(photo).then(() => invalidateBookPhotos(queryClient))
  }

  const choose = (photo: BookPhoto) => {
    const where = usedOn.get(photo.id)
    if (where) setConfirm({ photo, where })
    else doReplace(photo)
  }

  const doSwap = (otherId: string, otherItem: string) => {
    if (!page) return
    const problem = swapProblem(page, selectedId, otherId, otherItem === itemId)
    if (problem) {
      setNote({ text: problem, error: true })
      return
    }
    const r = keepLayout((f) => swapInItem(f, page, selectedId, otherId), selectedId)
    if (!r.ok) {
      setNote({ text: r.reason, error: true })
      return
    }
    commit(r.patch, null, 'Photos swapped.', selectedId)
    setMode(null)
    setNote({ text: 'Photos swapped.' })
  }
  handler.current = doSwap

  const upload = async (file: File) => {
    setBusy(true)
    setNote({ text: 'Uploading...' })
    try {
      const added = await addPhotoFile(book, file, user?.id ?? null)
      await queryClient.invalidateQueries({ queryKey: ['book-photos', book.id] })
      if (added.faces !== 'off') await queryClient.invalidateQueries({ queryKey: ['book-photo-faces'] })
      const photo = photoById.get(`b:${added.row.id}`) ?? bookPhotoAsPhoto(added.row)
      doReplace(photo, addedLine(added))
    } catch (e) {
      setNote({ text: `Could not upload: ${e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e)}`, error: true })
    } finally {
      setBusy(false)
    }
  }

  // Photos this item holds cannot be picked: Swap, or Put back under Photos, does that.
  const blocked = new Map<string, string>()
  for (const s of current.photo_ids) blocked.set(s.photo_id, s.photo_id === selectedId ? 'This is the photo being replaced.' : s.off ? 'Kept off the page in this entry: use Put back under Photos.' : 'Already in this entry: use Swap to change places.')
  const usedHere = new Map(usedOn)
  for (const s of current.photo_ids) if (!s.off) usedHere.set(s.photo_id, 'here')

  const tap = { minHeight: 44 }
  return (
    <Section title="Replace photo" name="replace">
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-secondary)' }}>
        {page ? `Photo ${position} on page ${page.number || '(left out)'}. ` : ''}The spot keeps its place, size and layout; the new photo comes with its own crop,
        caption and time. The old photo goes to the photo tray and Left out.
      </p>
      <div className="grid gap-2" data-replace-actions>
        <button
          className={`${smallButton} text-left`}
          style={{ ...tap, borderColor: mode === 'choose' ? 'var(--accent)' : 'var(--border-card)', color: mode === 'choose' ? 'var(--accent)' : 'var(--text-primary)' }}
          onClick={() => setMode(mode === 'choose' ? null : 'choose')}
          aria-expanded={mode === 'choose'}
          disabled={busy || !page}
          data-replace-choose
        >
          {mode === 'choose' ? 'Close the photos' : 'Choose from the book'}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          data-replace-file
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void upload(f)
          }}
        />
        <button className={`${smallButton} text-left`} style={{ ...tap, borderColor: 'var(--border-card)' }} onClick={() => fileRef.current?.click()} disabled={busy || !page} data-replace-upload>
          {busy ? 'Uploading...' : 'Upload a photo'}
        </button>
        <button
          className={`${smallButton} text-left`}
          style={{ ...tap, borderColor: mode === 'swap' ? 'var(--accent)' : 'var(--border-card)', color: mode === 'swap' ? 'var(--accent)' : 'var(--text-primary)' }}
          onClick={() => setMode(mode === 'swap' ? null : 'swap')}
          disabled={busy || !page || others.length === 0}
          aria-pressed={mode === 'swap'}
          data-replace-swap
        >
          {others.length === 0 ? 'Swap: no other photo on this page' : mode === 'swap' ? 'Cancel swap' : 'Swap with another photo on this page'}
        </button>
      </div>

      {mode === 'swap' && page && (
        <div className="mt-2" data-swap-choices>
          <p className="text-[11px] mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            Tap another photo on the page{combined ? ' (of the same day)' : ''}, or one here.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {others.map((id) => {
              const p = photoById.get(id)
              return (
                <button
                  key={id}
                  onClick={() => {
                    const owner = page.itemIds.find((it) => (it === itemId ? current.photo_ids : items.find((i) => i.id === it)?.photo_ids ?? []).some((s) => s.photo_id === id))
                    doSwap(id, owner ?? '')
                  }}
                  className="rounded overflow-hidden cursor-pointer border"
                  style={{ width: 56, height: 56, borderColor: 'var(--border-card)' }}
                  aria-label={`Swap with photo ${page.photoIds.indexOf(id) + 1}`}
                  data-swap-with={id}
                >
                  {p && <img src={photoThumbUrl(p)} alt="" className="w-full h-full object-cover" />}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {confirm && (
        <div className="mt-2 rounded-lg p-2 text-xs" style={{ background: 'var(--input-bg)', border: '1px solid var(--border-card)' }} data-replace-confirm>
          <p className="mb-2" style={{ color: 'var(--text-primary)' }}>
            {confirm.where === 'here' ? 'That photo is on this page already.' : `That photo is already on ${confirm.where.replace('p.', 'page')}.`} Use it here too? It will
            print twice.
          </p>
          <div className="flex gap-2">
            <button className={smallButton} style={{ ...tap, borderColor: 'var(--accent)', color: 'var(--accent)' }} onClick={() => doReplace(confirm.photo)} data-replace-confirm-yes>
              Use it here too
            </button>
            <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} onClick={() => setConfirm(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {mode === 'choose' && (
        <Suspense fallback={<p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>Loading the photos...</p>}>
          <ReplacePicker
            day={day}
            views={views}
            bookPhotos={bookPhotos}
            trayIds={trayIds}
            usedOn={usedHere}
            blocked={blocked}
            onPick={choose}
          />
        </Suspense>
      )}

      {note && (
        <p className="text-[11px] mt-2" style={{ color: note.error ? '#B23A35' : 'var(--text-secondary)' }} data-replace-note>
          {note.text}
        </p>
      )}
      <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
        Undo for 8 seconds. Nothing is deleted from the journal.
      </p>
    </Section>
  )
}
