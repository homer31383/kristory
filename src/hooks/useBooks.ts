import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { fetchAudiences, fetchItemAudiences, fetchItemTexts, fetchPhotoTags } from './useBookAudiences'
import { duplicateAudiences, duplicateItemTexts } from '../book/audiences'
import { getStorageUrl, preparePhotoUpload, PRINT_COPY_MAX_EDGE, PRINT_COPY_QUALITY, resizeImageSized, thumbPathFor } from '../lib/helpers'
import { useUser } from './useUser'
import { duplicateItemRow, writeItemPatch, type BookItemPatch } from '../book/itemWrites'
import type { Book, BookItem, BookPhotoRow, BookPhotoSlot, EntryPhoto, User } from '../types'
import {
  BOOK_PHOTO_PREFIX,
  bookPhotoKey,
  bookPhotoAsPhoto,
  draftItem,
  isBookPhotoId,
  photoPixels,
  type BookEntry,
  type BookMilestone,
  type BookPhoto,
} from '../book/model'
import { newCustomFields, placeKey, type NewPageType, type Placement } from '../book/custom'
import { remapCoverChoice } from '../book/cover'
import { readTakenAt, withTakenAt } from '../lib/exifTime'
import type { AddPlan } from '../book/addEntries'
import type { KeyMove } from '../book/reorder'
import { NEW_BOOK_EDGE } from '../book/edge'
import { removeUnreferencedFiles } from '../book/photoFiles'

export const BOOK_ENTRY_SELECT =
  'id, entry_date, ' +
  'sections:entry_sections!entry_id(id, user_id, content, updated_at, user:users!user_id(id, name)), ' +
  'photos:entry_photos!entry_id(*), ' +
  'tagged_items:tagged_items!entry_id(id, name, category:categories!category_id(id, name, emoji)), ' +
  'trip_entries:trip_entries!entry_id(trip:trips!trip_id(id, title, start_date, end_date, cover_photo_path))'

type QueryResult = PromiseLike<{ data: unknown; error: { message: string } | null }>

/** Reads every row past PostgREST's row cap, one range at a time. */
async function fetchPaged<T>(query: (from: number, to: number) => QueryResult, pageSize = 500): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query(from, from + pageSize - 1)
    if (error) throw error
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < pageSize) return out
  }
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

/**
 * The journal entries a book shows: the ones it draws from (its trip's
 * entries, or its date range; none for a book that started blank) plus every
 * entry added by hand (book_items.added_by_hand, 041), wherever it falls.
 */
export async function fetchBookEntries(book: Book): Promise<BookEntry[]> {
  const drawn = await fetchDrawnEntries(book)
  const have = new Set(drawn.map((e) => e.id))
  const { data: picked, error } = await supabase
    .from('book_items')
    .select('entry_id')
    .eq('book_id', book.id)
    .eq('added_by_hand', true)
    .not('entry_id', 'is', null)
  if (error) throw error
  const ids = [...new Set(((picked ?? []) as { entry_id: string }[]).map((r) => r.entry_id))].filter((id) => !have.has(id))
  if (ids.length === 0) return drawn
  const extra: BookEntry[] = []
  for (const part of chunk(ids, 150)) {
    const { data, error: e } = await supabase.from('journal_entries').select(BOOK_ENTRY_SELECT).in('id', part)
    if (e) throw e
    extra.push(...((data ?? []) as unknown as BookEntry[]))
  }
  return [...drawn, ...extra].sort((a, b) => a.entry_date.localeCompare(b.entry_date))
}

/** What decides which journal entries a book draws (auto-drafting). */
export type DrawSource = Pick<Book, 'entry_source' | 'trip_id' | 'date_from' | 'date_to'>

/**
 * The days a book would draw journal entries for, before it exists (the
 * new-book plan offers to add photos to them): id and date only, read only.
 */
export async function fetchDrawnEntryDays(src: DrawSource): Promise<{ id: string; entry_date: string }[]> {
  if (src.entry_source === 'none') return []
  if (src.trip_id) {
    const { data: links, error } = await supabase.from('trip_entries').select('entry_id').eq('trip_id', src.trip_id)
    if (error) throw error
    const ids = (links ?? []).map((l: { entry_id: string }) => l.entry_id)
    const out: { id: string; entry_date: string }[] = []
    for (const part of chunk(ids, 150)) {
      const { data, error: e } = await supabase.from('journal_entries').select('id, entry_date').in('id', part)
      if (e) throw e
      out.push(...((data ?? []) as { id: string; entry_date: string }[]))
    }
    return out.sort((a, b) => a.entry_date.localeCompare(b.entry_date))
  }
  return fetchPaged<{ id: string; entry_date: string }>((from, to) => {
    let q = supabase.from('journal_entries').select('id, entry_date')
    if (src.date_from) q = q.gte('entry_date', src.date_from)
    if (src.date_to) q = q.lte('entry_date', src.date_to)
    return q.order('entry_date').range(from, to)
  })
}

/** The entries auto-drafting reads: the trip's, or the date range's; none for entry_source 'none'. */
async function fetchDrawnEntries(book: DrawSource): Promise<BookEntry[]> {
  // A book with entry_source 'none' (started blank, or started with none in its dates) draws nothing from the journal.
  if (book.entry_source === 'none') return []
  if (book.trip_id) {
    const { data: links, error } = await supabase.from('trip_entries').select('entry_id').eq('trip_id', book.trip_id)
    if (error) throw error
    const ids = (links ?? []).map((l: { entry_id: string }) => l.entry_id)
    const entries: BookEntry[] = []
    for (const part of chunk(ids, 150)) {
      const { data, error: e } = await supabase.from('journal_entries').select(BOOK_ENTRY_SELECT).in('id', part)
      if (e) throw e
      entries.push(...((data ?? []) as unknown as BookEntry[]))
    }
    return entries.sort((a, b) => a.entry_date.localeCompare(b.entry_date))
  }

  return fetchPaged<BookEntry>((from, to) => {
    let q = supabase.from('journal_entries').select(BOOK_ENTRY_SELECT)
    if (book.date_from) q = q.gte('entry_date', book.date_from)
    if (book.date_to) q = q.lte('entry_date', book.date_to)
    return q.order('entry_date').range(from, to)
  })
}

// ── Books ────────────────────────────────────────────────────────────────────

export function useBooks() {
  return useQuery({
    queryKey: ['books'],
    queryFn: async () => {
      const { data, error } = await supabase.from('book_books').select('*').order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as Book[]
    },
  })
}

export function useBook(bookId: string | undefined) {
  return useQuery({
    queryKey: ['book', bookId],
    enabled: !!bookId,
    queryFn: async () => {
      const { data, error } = await supabase.from('book_books').select('*').eq('id', bookId!).maybeSingle()
      if (error) throw error
      return (data ?? null) as Book | null
    },
  })
}

export type NewBook = Pick<Book, 'title' | 'date_from' | 'date_to' | 'trip_id' | 'include_authors' | 'trim_size' | 'page_limit'> &
  Partial<BookWording> &
  Partial<Pick<Book, 'entry_source' | 'edge_safety' | 'auto_templates' | 'face_crops' | 'arrange_photos'>>

/**
 * The words a book prints on its covers, title page and dedication (036),
 * and how its pages mark who wrote what (038).
 */
export type BookWording = Pick<Book, 'cover_title' | 'subtitle' | 'byline' | 'dedication' | 'cover_date_line' | 'author_marks' | 'cover_title_font' | 'cover_subtitle_script'>

/**
 * Creates the book (with Safe margins unless told otherwise), then drafts
 * one item per journal entry it draws. When drafting fails, the book is
 * deleted again (its items cascade), so nothing half made is left.
 */
export async function createBookWithDrafts(input: NewBook, userId: string | null): Promise<Book> {
  const { data, error } = await supabase
    .from('book_books')
    // New books start with Safe margins (Edge safety, 048), the photo templates on photo pages and crops centered on faces (052);
    // books from before keep Off, and both off.
    .insert({ edge_safety: NEW_BOOK_EDGE, auto_templates: true, face_crops: true, arrange_photos: true, ...input, created_by: userId })
    .select()
    .single()
  if (error) throw error
  const book = data as Book
  try {
    const entries = await fetchDrawnEntries(book)
    await insertDrafts(entries.map((e) => draftItem(e, book, userId)))
  } catch (err) {
    const { error: e } = await supabase.from('book_books').delete().eq('id', book.id)
    if (e) console.error('[book] Could not remove the half-made book:', e.message)
    throw err
  }
  return book
}

/** Creates the book and drafts its entries (createBookWithDrafts). */
export function useCreateBook() {
  const queryClient = useQueryClient()
  const { user } = useUser()
  return useMutation({
    mutationFn: (input: NewBook) => createBookWithDrafts(input, user?.id ?? null),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['books'] })
    },
  })
}

async function insertDrafts(rows: ReturnType<typeof draftItem>[]) {
  for (const part of chunk(rows, 200)) {
    // ignoreDuplicates: an entry already in the book keeps its decisions.
    const { error } = await supabase
      .from('book_items')
      .upsert(part, { onConflict: 'book_id,entry_id', ignoreDuplicates: true })
    if (error) throw error
  }
}

/**
 * Copies a book, its book photos and every one of its items (included,
 * photos, crops, hidden text, layout and caption overrides, custom pages)
 * into a new book named "Copy of ...", with every done flag reset. Book
 * photo rows get new ids pointing at the same files ("b:" ids in the items
 * and cover are remapped). Journal entries, sections and photos are only
 * referenced, never copied or changed. If anything fails, the new book is
 * deleted again (items and photo rows cascade), so a failed copy leaves
 * nothing.
 */
/**
 * Duplicate book: the faces found in the book's own photos (052) for their
 * copies, so the copy is not checked again. Best effort: faces are only a
 * default for crops and Find faces can always look again, so a failure here
 * never stops the copy. Journal photos keep their one row, shared by books.
 */
async function copyBookPhotoFaces(idMap: Map<string, string>): Promise<void> {
  const ids = [...idMap.keys()].map((k) => k.slice(BOOK_PHOTO_PREFIX.length))
  try {
    for (const part of chunk(ids, 100)) {
      const { data, error } = await supabase.from('book_photo_faces').select('book_photo_id, faces, detector, created_by').in('book_photo_id', part)
      if (error) return
      const rows = ((data ?? []) as { book_photo_id: string; faces: unknown; detector: string; created_by: string | null }[]).map((r) => ({
        ...r,
        book_photo_id: (idMap.get(bookPhotoKey(r.book_photo_id)) ?? '').slice(BOOK_PHOTO_PREFIX.length),
      }))
      const fresh = rows.filter((r) => r.book_photo_id)
      if (fresh.length === 0) continue
      const { error: e } = await supabase.from('book_photo_faces').insert(fresh)
      if (e) return
    }
  } catch {
    // Faces are found again by Find faces.
  }
}

export function useDuplicateBook() {
  const queryClient = useQueryClient()
  const { user } = useUser()
  return useMutation({
    mutationFn: async (book: Book) => {
      const { id: sourceId, created_at: _c, updated_at: _u, created_by: _b, ...settings } = book
      const { data, error } = await supabase
        .from('book_books')
        .insert({
          ...settings,
          title: `Copy of ${book.title}`,
          // The wordmark falls back to the title, so pin it before renaming.
          cover_title: book.cover_title ?? book.title,
          created_by: user?.id ?? null,
        })
        .select()
        .single()
      if (error) throw error
      const copy = data as Book
      try {
        // Book photos: new rows, same files.
        const photos = await fetchPaged<BookPhotoRow>(
          (from, to) => supabase.from('book_photos').select('*').eq('book_id', sourceId).order('created_at').range(from, to),
          1000,
        )
        const idMap = new Map<string, string>()
        const photoRows = photos.map(({ id: oldId, created_at: _pc, ...p }) => {
          const id = crypto.randomUUID()
          idMap.set(bookPhotoKey(oldId), bookPhotoKey(id))
          // A batch (057) belongs to the source book: the copy's photos have none.
          const row: Record<string, unknown> = { ...p, id, book_id: copy.id }
          if ('import_batch_id' in row) row.import_batch_id = null
          return row
        })
        for (const part of chunk(photoRows, 200)) {
          const { error: e } = await supabase.from('book_photos').insert(part)
          if (e) throw e
        }
        await copyBookPhotoFaces(idMap)
        const remap = (id: string | null | undefined) => (id && idMap.get(id)) || id
        const remapSlots = (slots: BookPhotoSlot[]) => slots.map((s) => ({ ...s, photo_id: remap(s.photo_id)! }))
        // Focal points, strengths and "No photo" (cover_choice.front, .back) carry over as they are.
        if (book.cover_choice && (isBookPhotoId(book.cover_choice.photo_id) || isBookPhotoId(book.cover_choice.back_photo_id))) {
          const choice = remapCoverChoice(book.cover_choice, remap)
          const { error: e } = await supabase.from('book_books').update({ cover_choice: choice }).eq('id', copy.id)
          if (e) throw e
          copy.cover_choice = choice
        }

        const items = await fetchPaged<BookItem>(
          (from, to) => supabase.from('book_items').select('*').eq('book_id', sourceId).order('sort_key').range(from, to),
          1000,
        )
        const now = new Date().toISOString()
        // New ids up front, so a custom page's own section id (custom:<id>) can follow its row, and a combined group (051) lists the copies.
        const newIds = new Map(items.map((it) => [it.id, crypto.randomUUID()]))
        const itemIdOf = (id: string) => newIds.get(id) ?? id
        const rows = items.map((it) => duplicateItemRow(it, copy.id, remapSlots, user?.id ?? null, now, newIds.get(it.id), itemIdOf))
        for (const part of chunk(rows, 200)) {
          const { error: e } = await supabase.from('book_items').insert(part)
          if (e) throw e
        }

        // Proofread's ignored words for this book (047); the household dictionary is shared, not copied.
        const ignored = await fetchPaged<{ word: string; added_by: string | null }>(
          (from, to) => supabase.from('book_dictionary').select('word, added_by').eq('book_id', sourceId).order('word').range(from, to),
          1000,
        )
        for (const part of chunk(ignored.map((w) => ({ ...w, book_id: copy.id })), 200)) {
          const { error: e } = await supabase.from('book_dictionary').insert(part)
          if (e) throw e
        }

        // Audiences, photo tags and page restrictions (053): new ids, book photos and items mapped to the copies.
        const [audiences, photoTags, itemAudiences] = await Promise.all([fetchAudiences(sourceId), fetchPhotoTags(sourceId), fetchItemAudiences(sourceId)])
        const copied = duplicateAudiences(
          copy.id,
          audiences,
          photoTags,
          itemAudiences,
          (key) => (isBookPhotoId(key) ? idMap.get(key) ?? null : key),
          (id) => newIds.get(id) ?? null,
          user?.id ?? null,
        )
        for (const part of chunk(copied.audiences, 200)) {
          const { error: e } = await supabase.from('book_audiences').insert(part)
          if (e) throw e
        }
        for (const part of chunk(copied.photos, 200)) {
          const { error: e } = await supabase.from('book_photo_audiences').insert(part)
          if (e) throw e
        }
        for (const part of chunk(copied.items, 200)) {
          const { error: e } = await supabase.from('book_item_audiences').insert(part)
          if (e) throw e
        }
        // Each audience's own custom page text (054); before 054 the table is missing and there is none to copy.
        const texts = await fetchItemTexts(sourceId).catch(() => [])
        const copiedTexts = duplicateItemTexts(copy.id, texts, copied.ids, (id) => newIds.get(id) ?? null, user?.id ?? null)
        for (const part of chunk(copiedTexts, 200)) {
          const { error: e } = await supabase.from('book_item_audience_text').insert(part)
          if (e) throw e
        }
      } catch (err) {
        await supabase.from('book_books').delete().eq('id', copy.id)
        throw err
      }
      return copy
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['books'] })
    },
  })
}

export function useUpdateBook() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<NewBook & Pick<Book, 'cover_choice' | 'show_photo_times' | 'text_size' | 'caption_size' | 'front_matter'>> }) => {
      const { data, error } = await supabase
        .from('book_books')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single()
      if (error) throw error
      return data as Book
    },
    onSuccess: (book) => {
      queryClient.setQueryData(['book', book.id], book)
      queryClient.invalidateQueries({ queryKey: ['books'] })
      queryClient.invalidateQueries({ queryKey: ['book-entries', book.id] })
    },
  })
}

/** Deletes a book: its items and photo rows cascade, then the photo files no other book uses. */
export async function deleteBookFully(id: string): Promise<void> {
  // The book's photo files, before the rows cascade away.
  const photos = await fetchPaged<Pick<BookPhotoRow, 'path' | 'print_path' | 'thumb_path'>>(
    (from, to) => supabase.from('book_photos').select('*').eq('book_id', id).range(from, to),
    1000,
  )
  const { error } = await supabase.from('book_books').delete().eq('id', id)
  if (error) throw error
  await removeUnreferencedFiles(photos)
}

export function useDeleteBook() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteBookFully,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['books'] })
    },
  })
}

// ── Book photos (book_photos, migration 037) ─────────────────────────────────

export function useBookPhotos(bookId: string | undefined) {
  return useQuery({
    queryKey: ['book-photos', bookId],
    enabled: !!bookId,
    staleTime: 0,
    queryFn: () =>
      fetchPaged<BookPhotoRow>(
        (from, to) =>
          supabase.from('book_photos').select('*').eq('book_id', bookId!).order('taken_at', { nullsFirst: false }).order('created_at').range(from, to),
        1000,
      ),
  })
}

export interface BookPhotoMeta {
  /**
   * Local wall time "yyyy-MM-ddTHH:mm:ss" from EXIF, or null. Left out, it is
   * read from the file alongside the resize (never waited on; null when
   * missing, unreadable or slow).
   */
  taken_at?: string | null
  /** SHA-256 of the original, when the caller already worked it out (the import's exact-copy check). */
  content_hash?: string | null
  /** The "Add photos" batch (057); left out, the column is not written (it works before 057). */
  import_batch_id?: string | null
}

/** SHA-256 of a file as hex: book_photos.content_hash, and the import's exact-copy check. */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Stores one photo for a book with the journal's pipeline: a 1600 px
 * display copy at book/{book_id}/{uuid}.jpg and, when the original is
 * larger, a 3000 px print copy at print/book/{book_id}/{uuid}.jpg, then the
 * book_photos row. Both files go up before the row, and anything already
 * uploaded is removed when a later step fails, so a failure leaves nothing.
 */
export async function uploadBookPhoto(bookId: string, file: File, meta: BookPhotoMeta, userId: string | null): Promise<BookPhotoRow> {
  const exif = meta.taken_at === undefined ? readTakenAt(file) : Promise.resolve(meta.taken_at)
  const { result: [prepared, hash], takenAt } = await withTakenAt(exif, Promise.all([preparePhotoUpload(file), meta.content_hash || sha256Hex(file)]))
  const uuid = crypto.randomUUID()
  const path = `book/${bookId}/${uuid}.jpg`
  const printPath = prepared.print ? `print/book/${bookId}/${uuid}.jpg` : null
  const thumbPath = thumbPathFor(path)
  const bucket = supabase.storage.from('kristory-photos')
  const uploaded: string[] = []
  try {
    const { error: e1 } = await bucket.upload(path, prepared.blob, { contentType: 'image/jpeg' })
    if (e1) throw e1
    uploaded.push(path)
    if (printPath && prepared.print) {
      const { error: e2 } = await bucket.upload(printPath, prepared.print.blob, { contentType: 'image/jpeg' })
      if (e2) throw e2
      uploaded.push(printPath)
    }
    const { error: e3 } = await bucket.upload(thumbPath, prepared.thumb, { contentType: 'image/jpeg' })
    if (e3) throw e3
    uploaded.push(thumbPath)
    const { data, error } = await supabase
      .from('book_photos')
      .insert({
        book_id: bookId,
        path,
        print_path: printPath,
        width: prepared.width,
        height: prepared.height,
        print_width: prepared.print?.width ?? null,
        print_height: prepared.print?.height ?? null,
        taken_at: takenAt,
        original_name: file.name || null,
        original_size: file.size,
        content_hash: hash,
        created_by: userId,
        thumb_path: thumbPath,
        ...(meta.import_batch_id ? { import_batch_id: meta.import_batch_id } : {}),
      })
      .select()
      .single()
    if (error) throw error
    return data as BookPhotoRow
  } catch (err) {
    if (uploaded.length) await bucket.remove(uploaded)
    throw err
  }
}

/** Uploads photos from the device into the book (one at a time), for the editor's tray. */
export function useUploadBookPhotos(bookId: string) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  return useMutation({
    mutationFn: async (files: File[]) => {
      const rows: BookPhotoRow[] = []
      for (const f of files) rows.push(await uploadBookPhoto(bookId, f, {}, user?.id ?? null))
      return rows
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['book-photos', bookId] }),
  })
}

// ── Custom pages (book_items kind 'custom', migration 037) ───────────────────

/**
 * Adds a custom page or chapter at a place in the book and returns it.
 * Custom items that had to move to make room are saved first.
 */
export function useCreateCustomItem(bookId: string) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  return useMutation({
    mutationFn: async ({ type, place, items }: { type: NewPageType; place: Placement; items: BookItem[] }) => {
      const plan = placeKey(items, place)
      const now = new Date().toISOString()
      for (const m of plan.moves) {
        const { error } = await supabase.from('book_items').update({ sort_key: m.sort_key, updated_at: now }).eq('id', m.id)
        if (error) throw error
      }
      const { data, error } = await supabase
        .from('book_items')
        .insert({
          book_id: bookId,
          entry_id: null,
          kind: 'custom',
          sort_key: plan.key,
          included: true,
          photo_ids: [],
          ...newCustomFields(type),
          updated_by: user?.id ?? null,
        })
        .select()
        .single()
      if (error) throw error
      return data as BookItem
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['book-items', bookId] }),
  })
}

/** Deletes a custom page or chapter. Entries are only ever skipped, never deleted. */
export function useDeleteCustomItem(bookId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (itemId: string) => {
      const { error } = await supabase.from('book_items').delete().eq('id', itemId).eq('kind', 'custom')
      if (error) throw error
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['book-items', bookId] }),
  })
}

// ── Add journal entries (041) ────────────────────────────────────────────────

/** Journal entries in a date range (either end open), newest first, for the Add journal entries list. Read only. */
export function useJournalEntriesInRange(from: string, to: string) {
  return useQuery({
    queryKey: ['journal-pick', from, to],
    queryFn: () =>
      fetchPaged<BookEntry>((a, b) => {
        let q = supabase.from('journal_entries').select(BOOK_ENTRY_SELECT)
        if (from) q = q.gte('entry_date', from)
        if (to) q = q.lte('entry_date', to)
        return q.order('entry_date', { ascending: false }).range(a, b)
      }, 300),
  })
}

/**
 * Puts hand-picked journal entries into a book (planAddEntries): new rows
 * are inserted (an entry someone else added meanwhile is left as they made
 * it), rows already there are included and marked as added by hand, and a
 * custom item sitting on an entry's exact key moves just after it. Photo-only
 * pages are deleted only after their photos are saved on the entry's row.
 * Only book_items is written.
 */
export function useAddEntriesToBook(bookId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (plan: AddPlan) => {
      const now = new Date().toISOString()
      const saved = new Set<string>()
      for (const part of chunk(plan.inserts, 200)) {
        const { data, error } = await supabase
          .from('book_items')
          .upsert(part, { onConflict: 'book_id,entry_id', ignoreDuplicates: true })
          .select('entry_id')
        if (error) throw error
        for (const r of (data ?? []) as { entry_id: string }[]) saved.add(r.entry_id)
      }
      for (const u of plan.updates) {
        const { data, error } = await supabase.from('book_items').update({ ...u.patch, updated_at: now }).eq('id', u.id).select('entry_id')
        if (error) throw error
        for (const r of (data ?? []) as { entry_id: string }[]) saved.add(r.entry_id)
      }
      for (const m of plan.moves) {
        const { error } = await supabase.from('book_items').update({ sort_key: m.sort_key, updated_at: now }).eq('id', m.id)
        if (error) throw error
      }
      const drop = [...plan.emptied].filter(([entryId]) => saved.has(entryId)).flatMap(([, ids]) => ids)
      for (const part of chunk(drop, 100)) {
        const { error } = await supabase.from('book_items').delete().in('id', part).eq('kind', 'custom')
        if (error) throw error
      }
      return { added: saved.size }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['book-items', bookId] })
      queryClient.invalidateQueries({ queryKey: ['book-entries', bookId] })
    },
  })
}

/** Book photo rows as placeable photos, keyed "b:<id>". */
export function bookPhotoById(rows: BookPhotoRow[] | undefined): Map<string, BookPhoto> {
  const out = new Map<string, BookPhoto>()
  for (const r of rows ?? []) out.set(bookPhotoKey(r.id), bookPhotoAsPhoto(r))
  return out
}

// ── What a book reads ────────────────────────────────────────────────────────

export function useBookEntries(book: Book | null | undefined) {
  return useQuery({
    queryKey: ['book-entries', book?.id, book?.date_from, book?.date_to, book?.trip_id, book?.entry_source],
    enabled: !!book,
    queryFn: () => fetchBookEntries(book!),
  })
}

/** Every item of a book, in book order. */
export function fetchBookItems(bookId: string): Promise<BookItem[]> {
  return fetchPaged<BookItem>(
    (from, to) => supabase.from('book_items').select('*').eq('book_id', bookId).order('sort_key').range(from, to),
    1000,
  )
}

export function useBookItems(bookId: string | undefined) {
  return useQuery({
    queryKey: ['book-items', bookId],
    enabled: !!bookId,
    // Always refetch when the app regains focus: that is how changes other
    // than include/done (which arrive by realtime) reach the other person.
    staleTime: 0,
    queryFn: () => fetchBookItems(bookId!),
  })
}

export function useBookMilestones() {
  return useQuery({
    queryKey: ['book-milestones'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('baby_milestones')
        .select('entry_id, title, milestone_type')
        .not('entry_id', 'is', null)
      if (error) throw error
      return (data ?? []) as BookMilestone[]
    },
  })
}

export function useKristoryUsers() {
  return useQuery({
    queryKey: ['kristory-users'],
    staleTime: 1000 * 60 * 30,
    queryFn: async () => {
      const { data, error } = await supabase.from('users').select('id, name')
      if (error) throw error
      return (data ?? []) as User[]
    },
  })
}

/**
 * Entries written after the book was made (or brought in by a wider range)
 * get a draft item. Existing items are never touched or removed.
 */
export function useSyncBookItems(book: Book | null | undefined, entries: BookEntry[] | undefined, items: BookItem[] | undefined) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  const running = useRef(false)
  useEffect(() => {
    if (!book || !entries || !items || running.current) return
    const have = new Set(items.map((i) => i.entry_id).filter((id): id is string => !!id))
    const missing = entries.filter((e) => !have.has(e.id))
    if (missing.length === 0) return
    running.current = true
    insertDrafts(missing.map((e) => draftItem(e, book, user?.id ?? null)))
      .then(() => queryClient.invalidateQueries({ queryKey: ['book-items', book.id] }))
      .catch((err) => console.error('[book] Could not add new entries:', err))
      .finally(() => {
        running.current = false
      })
  }, [book, entries, items, user, queryClient])
}

// ── Item updates ─────────────────────────────────────────────────────────────

export type { BookItemPatch }

/** Same patch to one or many items. Optimistic; last save wins. */
export function useUpdateBookItems(bookId: string) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  const key = ['book-items', bookId]
  return useMutation({
    mutationFn: async ({ ids, patch }: { ids: string[]; patch: BookItemPatch }) => {
      await writeItemPatch(supabase, ids, patch, user?.id ?? null, new Date().toISOString())
    },
    onMutate: async ({ ids, patch }) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<BookItem[]>(key)
      const idSet = new Set(ids)
      const now = new Date().toISOString()
      queryClient.setQueryData<BookItem[]>(key, (old) =>
        old?.map((i) => (idSet.has(i.id) ? { ...i, ...patch, updated_by: user?.id ?? null, updated_at: now } : i)),
      )
      return { previous }
    },
    onError: (err, _vars, ctx) => {
      console.error('[book] Item update failed:', err)
      if (ctx?.previous) queryClient.setQueryData(key, ctx.previous)
      queryClient.invalidateQueries({ queryKey: key })
    },
  })
}

/**
 * Reorders items (Review: drag, Move up or down, Reset to date order): each
 * new sort_key is shown at once, then written one item at a time through
 * writeItemPatch (book_items only, sort_key alone, last save wins). A
 * failure puts the previous order back and refetches.
 */
export function useMoveBookItems(bookId: string) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  const key = ['book-items', bookId]
  return useMutation({
    mutationFn: async (moves: KeyMove[]) => {
      for (const m of moves) await writeItemPatch(supabase, [m.id], { sort_key: m.sort_key }, user?.id ?? null, new Date().toISOString())
    },
    onMutate: async (moves) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<BookItem[]>(key)
      const to = new Map(moves.map((m) => [m.id, m.sort_key]))
      const now = new Date().toISOString()
      queryClient.setQueryData<BookItem[]>(key, (old) =>
        old?.map((i) => (to.has(i.id) ? { ...i, sort_key: to.get(i.id)!, updated_by: user?.id ?? null, updated_at: now } : i)),
      )
      return { previous }
    },
    onError: (err, _vars, ctx) => {
      console.error('[book] Reorder failed:', err)
      if (ctx?.previous) queryClient.setQueryData(key, ctx.previous)
      queryClient.invalidateQueries({ queryKey: key })
    },
  })
}

/**
 * Live include, done, order (sort_key) and "changed by" from the other
 * person. Only those fields are merged, so an editor open on this device is
 * never overwritten mid-edit (the editor's draft holds none of them);
 * everything else arrives with the next refetch.
 */
export function useBookItemsRealtime(bookId: string | undefined) {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!bookId) return
    const key = ['book-items', bookId]
    const channel = supabase
      .channel(`book-items-${bookId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'book_items', filter: `book_id=eq.${bookId}` },
        (payload) => {
          const row = payload.new as BookItem
          const before = queryClient.getQueryData<BookItem[]>(key)?.find((i) => i.id === row.id)
          if (before && row.added_by_hand !== undefined && before.added_by_hand !== row.added_by_hand) {
            // Someone added this entry by hand: it may now show outside the range.
            queryClient.invalidateQueries({ queryKey: ['book-entries', bookId] })
            queryClient.invalidateQueries({ queryKey: key })
            return
          }
          queryClient.setQueryData<BookItem[]>(key, (old) =>
            old?.map((i) =>
              i.id === row.id
                ? { ...i, included: row.included, done: row.done, sort_key: row.sort_key ?? i.sort_key, updated_by: row.updated_by, updated_at: row.updated_at }
                : i,
            ),
          )
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'book_items', filter: `book_id=eq.${bookId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: key })
          queryClient.invalidateQueries({ queryKey: ['book-entries', bookId] })
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'book_items', filter: `book_id=eq.${bookId}` },
        () => queryClient.invalidateQueries({ queryKey: key }),
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [bookId, queryClient])
}

// ── Photo sizes ──────────────────────────────────────────────────────────────

function loadImageSize(url: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => resolve(null)
    img.src = url
  })
}

/**
 * Photos uploaded before migration 034 have no width/height. Measure them in
 * the background, save the size on entry_photos (once per photo, ever), and
 * patch the cached entries so orientation and DPI fill in as it goes.
 */
export function usePhotoSizeBackfill(book: Book | null | undefined, entries: BookEntry[] | undefined) {
  const queryClient = useQueryClient()
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  // Read through refs so the cache patches below do not restart the run.
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const bookRef = useRef(book)
  bookRef.current = book
  const loaded = !!entries
  const runKey = book ? `${book.id}|${book.date_from}|${book.date_to}|${book.trip_id}` : null

  useEffect(() => {
    const b = bookRef.current
    const list = entriesRef.current
    if (!runKey || !b || !list) return
    const missing = list.flatMap((e) => e.photos.filter((p) => !p.width || !p.height))
    if (missing.length === 0) return
    let cancelled = false
    const key = ['book-entries', b.id, b.date_from, b.date_to, b.trip_id]

    ;(async () => {
      let done = 0
      setProgress({ done, total: missing.length })
      const sizes = new Map<string, { w: number; h: number }>()
      const flush = () => {
        if (sizes.size === 0) return
        const batch = new Map(sizes)
        sizes.clear()
        queryClient.setQueryData<BookEntry[]>(key, (old) =>
          old?.map((e) => ({
            ...e,
            photos: e.photos.map((p) => {
              const s = batch.get(p.id)
              return s ? { ...p, width: s.w, height: s.h } : p
            }),
          })),
        )
      }
      const queue = [...missing]
      const worker = async () => {
        while (!cancelled && queue.length > 0) {
          const photo = queue.shift()!
          const size = await loadImageSize(getStorageUrl(photo.storage_path))
          if (size) {
            sizes.set(photo.id, size)
            const { error } = await supabase
              .from('entry_photos')
              .update({ width: size.w, height: size.h })
              .eq('id', photo.id)
            if (error) console.error('[book] Could not save photo size:', error.message)
          }
          done++
          if (done % 12 === 0) {
            flush()
            setProgress({ done, total: missing.length })
          }
        }
      }
      await Promise.all([worker(), worker(), worker(), worker()])
      if (cancelled) return
      flush()
      setProgress(null)
    })()

    return () => {
      cancelled = true
      setProgress(null)
    }
  }, [runKey, loaded, queryClient])

  return progress
}

// ── Photos from outside the book's entries ───────────────────────────────────

type PhotoRow = EntryPhoto & { entry: { entry_date: string } | null }

function withDate(rows: PhotoRow[]): BookPhoto[] {
  return rows
    .filter((r) => r.entry)
    .map(({ entry, ...p }) => ({ ...p, entry_date: entry!.entry_date }))
}

/**
 * Journal photos between two dates (inclusive), oldest first: the editor's
 * "Nearby days" and "Library" sections. Only entry photos; Library item
 * covers are low resolution and never offered.
 */
export function useJournalPhotos(from: string | null, to: string | null) {
  return useQuery({
    queryKey: ['journal-photos', from, to],
    enabled: !!from && !!to,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const entries = await fetchPaged<{ entry_date: string; photos: EntryPhoto[] }>(
        (start, end) =>
          supabase
            .from('journal_entries')
            .select('entry_date, photos:entry_photos!entry_id(*)')
            .gte('entry_date', from!)
            .lte('entry_date', to!)
            .order('entry_date')
            .range(start, end),
      )
      return entries.flatMap((e) =>
        [...e.photos].sort((a, b) => a.display_order - b.display_order).map((p) => ({ ...p, entry_date: e.entry_date })),
      )
    },
  })
}

/** Photos a book's items use that belong to entries outside the book (nearby days, library). */
export function useBookExtraPhotos(ids: string[]) {
  const key = [...ids].sort()
  return useQuery({
    queryKey: ['book-extra-photos', key],
    enabled: key.length > 0,
    queryFn: async () => {
      const out: BookPhoto[] = []
      for (const part of chunk(key, 150)) {
        const { data, error } = await supabase
          .from('entry_photos')
          .select('*, entry:journal_entries!entry_id(entry_date)')
          .in('id', part)
        if (error) throw error
        out.push(...withDate((data ?? []) as unknown as PhotoRow[]))
      }
      return out
    },
  })
}

/**
 * A photo without a saved size (uploaded before migration 034) gets measured
 * and saved when it is placed in a book, so orientation and DPI work.
 */
export async function ensurePhotoSize(photo: EntryPhoto): Promise<void> {
  if (photo.width && photo.height) return
  const size = await loadImageSize(getStorageUrl(photo.storage_path))
  if (!size) return
  const { error } = await supabase.from('entry_photos').update({ width: size.w, height: size.h }).eq('id', photo.id)
  if (error) console.error('[book] Could not save photo size:', error.message)
}

/** Refetches everything that holds photo rows after one changes. */
export function invalidateBookPhotos(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ['book-entries'] })
  queryClient.invalidateQueries({ queryKey: ['book-extra-photos'] })
  queryClient.invalidateQueries({ queryKey: ['journal-photos'] })
}

/** Shapes further apart than this are not the same photo. */
const SAME_SHAPE_TOLERANCE = 0.03

/**
 * "Replace with original" for an older photo the book uses: makes a 3000 px
 * print copy from the original file and records it on entry_photos. The
 * journal photo (storage_path) is not touched. A file whose shape does not
 * match the photo is refused, so a wrong pick cannot slip into the book.
 */
export function useReplaceWithOriginal() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ photo, file }: { photo: BookPhoto; file: File }) => {
      const print = await resizeImageSized(file, PRINT_COPY_MAX_EDGE, PRINT_COPY_QUALITY)
      const known = photoPixels(photo) ?? (await loadImageSize(getStorageUrl(photo.storage_path)))
      if (known) {
        const a = known.w / known.h
        const b = print.width / print.height
        if (Math.abs(a - b) / a > SAME_SHAPE_TOLERANCE) {
          throw new Error('That file is a different shape from this photo. Pick the original of the same photo.')
        }
      }
      if (Math.max(print.width, print.height) <= Math.max(known?.w ?? 0, known?.h ?? 0)) {
        throw new Error('That file is no larger than the photo the book already has.')
      }
      const path = `print/${photo.entry_date}/${crypto.randomUUID()}.jpg`
      const { error: upErr } = await supabase.storage.from('kristory-photos').upload(path, print.blob, { contentType: 'image/jpeg' })
      if (upErr) throw upErr
      const { error } = await supabase
        .from('entry_photos')
        .update({ print_path: path, print_width: print.width, print_height: print.height })
        .eq('id', photo.id)
      if (error) {
        await supabase.storage.from('kristory-photos').remove([path])
        throw error
      }
      // The old print copy, if any, is no longer referenced.
      if (photo.print_path) await supabase.storage.from('kristory-photos').remove([photo.print_path])
    },
    onSuccess: () => invalidateBookPhotos(queryClient),
  })
}
