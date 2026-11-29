import { useMemo } from 'react'
import { bookPhotoById, useBook, useBookEntries, useBookExtraPhotos, useBookItems, useBookMilestones, useBookPhotos } from './useBooks'
import { buildItemView, customEntry, isBookPhotoId, type BookMilestone, type BookPhoto, type ItemView } from '../book/model'
import { paginate } from '../book/paginate'
import { buildCoverData } from '../book/cover'
import { useTextFitter } from '../book/fit'
import type { BookItem } from '../types'
import { useBookFaces } from './useBookFaces'
import { faceBoxOf } from '../book/faceCrop'

/**
 * Everything the review, editor, crops, preview and print screens need,
 * computed one way: the book, its item views, the pages from paginate()
 * (text measured on the real layouts once the fonts load), and the cover.
 *
 * `draft` (the entry editor's unsaved item) replaces the saved row of the
 * same id, so the editor previews its changes in the real book.
 */
export function useBookPagination(bookId: string | undefined, draft?: BookItem | null) {
  const bookQ = useBook(bookId)
  const book = bookQ.data
  const entriesQ = useBookEntries(book)
  const itemsQ = useBookItems(bookId)
  const { data: milestones = [] } = useBookMilestones()
  const bookPhotosQ = useBookPhotos(bookId)
  const bookPhotoRows = bookPhotosQ.data
  const fit = useTextFitter()
  const entries = entriesQ.data
  const savedItems = itemsQ.data

  const items = useMemo(
    () => (draft && savedItems ? savedItems.map((i) => (i.id === draft.id ? draft : i)) : savedItems),
    [savedItems, draft],
  )

  // Photos placed from nearby days or the library, and cover photos picked
  // by date, live outside the book's entries.
  const known = useMemo(() => new Set((entries ?? []).flatMap((e) => e.photos.map((p) => p.id))), [entries])
  const coverFront = book?.cover_choice?.photo_id ?? null
  const coverBack = book?.cover_choice?.back_photo_id ?? null
  const extraIds = useMemo(() => {
    if (!entries) return []
    const used = (items ?? []).flatMap((i) => i.photo_ids.map((s) => s.photo_id))
    for (const id of [coverFront, coverBack]) if (id) used.push(id)
    return [...new Set(used)].filter((id) => !known.has(id) && !isBookPhotoId(id))
  }, [entries, items, known, coverFront, coverBack])
  const extraQ = useBookExtraPhotos(extraIds)
  const extraPhotos = extraQ.data
  // Faces (052), only while the book's "Center crops on faces" is on: off, no photo carries a face and crops are as before.
  const faceCrops = !!book?.face_crops
  const facesQ = useBookFaces(faceCrops)
  const faces = faceCrops ? facesQ.data : undefined

  const derived = useMemo(() => {
    const photoById = new Map<string, BookPhoto>()
    const entryById = new Map((entries ?? []).map((e) => [e.id, e]))
    for (const e of entries ?? []) for (const p of e.photos) photoById.set(p.id, { ...p, entry_date: e.entry_date })
    for (const p of extraPhotos ?? []) if (!photoById.has(p.id)) photoById.set(p.id, p)
    for (const [id, p] of bookPhotoById(bookPhotoRows)) photoById.set(id, p)
    if (faces) {
      for (const [id, p] of photoById) {
        const face = faceBoxOf(faces.get(id))
        if (face) photoById.set(id, { ...p, face })
      }
    }
    const milestoneByEntry = new Map<string, BookMilestone>(milestones.map((m) => [m.entry_id, m]))

    const views: ItemView[] = []
    if (book) {
      for (const item of items ?? []) {
        // A custom item reads a stand-in entry; an entry item its journal entry (when in range).
        const entry = item.kind === 'custom' ? customEntry(item) : item.entry_id ? entryById.get(item.entry_id) : undefined
        if (entry) views.push(buildItemView(item, entry, book, photoById, milestoneByEntry))
      }
      views.sort((a, b) => a.item.sort_key - b.item.sort_key || a.entry.entry_date.localeCompare(b.entry.entry_date))
    }
    const bookTrip =
      book?.trip_id ? entries?.flatMap((e) => e.trip_entries).find((te) => te.trip?.id === book.trip_id)?.trip ?? null : null
    const ready = !!book && !!entries && !!items
    const pagination = ready ? paginate(book, views, bookTrip, fit) : null
    return {
      views,
      viewById: new Map(views.map((v) => [v.item.id, v])),
      photoById,
      entryById,
      milestoneByEntry,
      bookTrip,
      pagination,
      // Automatic cover photos and the back line never come from a page left out of the book (050).
      coverData: ready && pagination ? buildCoverData(book, views, photoById, pagination) : null,
    }
  }, [book, entries, items, milestones, fit, extraPhotos, bookPhotoRows, faces])

  return {
    book,
    entries,
    items,
    bookPhotos: bookPhotoRows,
    isLoading: bookQ.isLoading || (!!book && (entriesQ.isLoading || itemsQ.isLoading || bookPhotosQ.isLoading)),
    error: (bookQ.error ?? entriesQ.error ?? itemsQ.error) as Error | null,
    measured: !!fit,
    /** The text fitter (null until the book fonts load), for a preview that paginates the book with a change. */
    fit,
    /** Faces found (052), by photo key, while the book's "Center crops on faces" is on; undefined otherwise or until read. */
    faces,
    ...derived,
  }
}
