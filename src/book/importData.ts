import { supabase } from '../lib/supabase'
import { getStorageUrl } from '../lib/helpers'
import type { BookItem, BookPhotoRow } from '../types'
import { keyForDate } from './custom'
import { bookPhotoKey, heroIdFor } from './model'
import { appendPhotoSlots } from './addEntries'
import { writeItemPatch } from './itemWrites'
import { removeUnreferencedFiles } from './photoFiles'
import { dHashFromGray, FILL_FIELDS, type BookPhotoFacts, type FillField, type FillPatch, type JournalPhotoLite } from './importPlan'

/** Batch photo import, the network and canvas part. The rules are in importPlan.ts. */

const BUCKET = 'kristory-photos'
const PAGE = 1000

/**
 * Every earlier import in every book, for the duplicate checks (household
 * only, through RLS): the looser marks look at all books, the exact-copy
 * check (content_hash) only at this book's rows.
 */
export async function fetchExistingBookPhotos(): Promise<BookPhotoFacts[]> {
  const out: BookPhotoFacts[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('book_photos')
      .select('id, book_id, content_hash, original_name, original_size, taken_at, width, height')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...((data ?? []) as BookPhotoFacts[]))
    if ((data ?? []).length < PAGE) return out
  }
}

/**
 * Fills in details on a photo already in this book from a re-imported copy
 * of the same file: one field at a time, each only while it is still empty
 * in the database (`is null`), so a value set meanwhile, by anyone, is never
 * overwritten. Writes book_photos alone, and only this book's row. Each
 * field written is added to `written` as it goes (so a failure part way
 * still says what was written), which is also returned.
 */
export async function fillBookPhoto(bookId: string, id: string, patch: FillPatch, written: FillField[] = []): Promise<FillField[]> {
  for (const field of FILL_FIELDS) {
    const value = patch[field]
    if (value === undefined) continue
    const { data, error } = await supabase
      .from('book_photos')
      .update({ [field]: value })
      .eq('id', id)
      .eq('book_id', bookId)
      .is(field, null)
      .select('id')
    if (error) throw error
    if ((data ?? []).length > 0) written.push(field)
  }
  return written
}

export interface JournalPhotoWithSrc extends JournalPhotoLite {
  /** Smallest copy to fingerprint: the thumbnail, else the display copy. */
  src: string
}

/** Journal photos on the given days (read only; the journal is never written). */
export async function fetchJournalPhotosOn(days: string[]): Promise<JournalPhotoWithSrc[]> {
  const out: JournalPhotoWithSrc[] = []
  const unique = [...new Set(days)]
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await supabase
      .from('journal_entries')
      .select('entry_date, photos:entry_photos!entry_id(id, width, height, storage_path, thumb_path)')
      .in('entry_date', unique.slice(i, i + 100))
    if (error) throw error
    type Row = { entry_date: string; photos: { id: string; width: number | null; height: number | null; storage_path: string; thumb_path: string | null }[] }
    for (const e of (data ?? []) as Row[]) {
      for (const p of e.photos ?? []) {
        out.push({ id: p.id, date: e.entry_date, width: p.width, height: p.height, src: getStorageUrl(p.thumb_path || p.storage_path) })
      }
    }
  }
  return out
}

/**
 * A 64-bit difference hash of an image: drawn at 9 x 8 in grayscale. Throws
 * when the image cannot be read (for example a cross-origin image without
 * CORS); the caller then keeps the weaker flag.
 */
export function fingerprint(src: string, crossOrigin: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (crossOrigin) img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 9
        canvas.height = 8
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('No canvas')
        ctx.drawImage(img, 0, 0, 9, 8)
        const px = ctx.getImageData(0, 0, 9, 8).data
        const gray = new Array<number>(72)
        for (let i = 0; i < 72; i++) gray[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114
        resolve(dHashFromGray(gray))
      } catch (err) {
        reject(err)
      }
    }
    img.onerror = () => reject(new Error('Could not load image'))
    img.src = src
  })
}

export interface StorageUse {
  bytes: number
  files: number
  /** Average stored size per kind of copy, when the book has some. */
  avg: { display: number | null; print: number | null; thumb: number | null }
}

async function folderUse(prefix: string): Promise<{ bytes: number; files: number }> {
  let bytes = 0
  let files = 0
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage.from(BUCKET).list(prefix, { limit: PAGE, offset })
    if (error) throw error
    for (const f of data ?? []) {
      const size = (f.metadata as { size?: number } | null)?.size
      if (typeof size === 'number') {
        bytes += size
        files++
      }
    }
    if ((data ?? []).length < PAGE) return { bytes, files }
  }
}

/** Storage used by this book's own photos: display copies, print copies and thumbnails. */
export async function bookStorageUse(bookId: string): Promise<StorageUse> {
  const [display, print, thumb] = await Promise.all([
    folderUse(`book/${bookId}`),
    folderUse(`print/book/${bookId}`),
    folderUse(`thumbs/book/${bookId}`),
  ])
  const avg = (u: { bytes: number; files: number }) => (u.files ? u.bytes / u.files : null)
  return {
    bytes: display.bytes + print.bytes + thumb.bytes,
    files: display.files + print.files + thumb.files,
    avg: { display: avg(display), print: avg(print), thumb: avg(thumb) },
  }
}

export interface ImportGroupResult {
  day: string
  /** Imported photos in page order. */
  rows: BookPhotoRow[]
}

/**
 * Makes one custom photo page per imported group, dated to its day and placed
 * after everything already on that day (keyForDate). Groups go in date order,
 * so two parts of one day stay in order. Returns the new item ids.
 */
/**
 * One custom photo page per group, after everything on its day. With
 * `perPage` (Import's "Photos per page"), each page's photos are placed by
 * hand on its first page (so the five and six photo grids can be used), and
 * a page of one prints as a full photo.
 */
export async function createImportedItems(
  bookId: string,
  groups: ImportGroupResult[],
  items: BookItem[],
  userId: string | null,
  perPage: number | null = null,
  /** Each new page's id is pushed here as soon as it is made, so a failure halfway still knows what to take back. */
  ids: string[] = [],
): Promise<string[]> {
  const local = [...items]
  const now = new Date().toISOString()
  for (const g of groups) {
    if (g.rows.length === 0) continue
    const plan = keyForDate(local, '', g.day)
    for (const m of plan.moves) {
      const { error } = await supabase.from('book_items').update({ sort_key: m.sort_key, updated_at: now }).eq('id', m.id)
      if (error) throw error
      const it = local.find((i) => i.id === m.id)
      if (it) it.sort_key = m.sort_key
    }
    const { data, error } = await supabase
      .from('book_items')
      .insert({
        book_id: bookId,
        entry_id: null,
        kind: 'custom',
        sort_key: plan.key,
        included: true,
        photo_ids: g.rows.map((r) =>
          perPage ? { photo_id: bookPhotoKey(r.id), page: 0, ...(perPage === 1 ? { full: true } : {}) } : { photo_id: bookPhotoKey(r.id) },
        ),
        hero_photo_id: null,
        custom_style: 'page',
        custom_author: 'none',
        custom_date: g.day,
        custom_title: null,
        custom_body: null,
        custom_show_date: true,
        updated_by: userId,
      })
      .select()
      .single()
    if (error) throw error
    local.push(data as BookItem)
    ids.push((data as BookItem).id)
  }
  return ids
}

/** Photos a new book's import added to a journal entry's row, so "Remove these" can take them out again. */
export interface AttachRecord {
  itemId: string
  /** The "b:<id>" slots added. */
  added: string[]
  /** Whether the entry was included before (a draft with nothing for the chosen authors starts skipped). */
  wasIncluded: boolean
}

/**
 * A new book's import: adds each day's uploaded photos to that day's
 * drafted journal entry row, after its own photos (appendPhotoSlots, as Add
 * journal entries does), and includes the entry, since it now has photos.
 * book_items only; the journal is never written. An entry with no row (it
 * was deleted from the journal meanwhile) is returned in `missing`, so its
 * photos can become pages instead. Each record is pushed to `records` as
 * soon as its write succeeds.
 */
export async function attachImported(
  items: BookItem[],
  attach: { entryId: string; day: string; rows: BookPhotoRow[] }[],
  userId: string | null,
  records: AttachRecord[] = [],
): Promise<{ records: AttachRecord[]; missing: { day: string; rows: BookPhotoRow[] }[] }> {
  const missing: { day: string; rows: BookPhotoRow[] }[] = []
  const now = new Date().toISOString()
  for (const a of attach) {
    if (a.rows.length === 0) continue
    const item = items.find((i) => i.kind === 'entry' && i.entry_id === a.entryId)
    if (!item) {
      missing.push({ day: a.day, rows: a.rows })
      continue
    }
    const added = a.rows.map((r) => bookPhotoKey(r.id))
    const photo_ids = appendPhotoSlots(item.photo_ids, added.map((photo_id) => ({ photo_id })))
    await writeItemPatch(supabase, [item.id], { photo_ids, hero_photo_id: heroIdFor(photo_ids), included: true }, userId, now)
    item.photo_ids = photo_ids
    item.hero_photo_id = heroIdFor(photo_ids)
    records.push({ itemId: item.id, added, wasIncluded: item.included })
    item.included = true
  }
  return { records, missing }
}

/**
 * "Remove these": takes the imported photos out of any journal entry rows
 * they were added to (reading each row fresh, so other changes stay; an
 * entry that was skipped before is skipped again), deletes the pages and
 * photos the import made, then the files no book_photos row uses any more
 * (a duplicate of the book made meanwhile shares them, and keeps them).
 */
export async function removeImport(itemIds: string[], rows: BookPhotoRow[], attached: AttachRecord[] = []): Promise<void> {
  await unplacePhotos(itemIds, attached)
  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await supabase.from('book_photos').delete().in('id', rows.slice(i, i + 100).map((r) => r.id))
    if (error) throw error
  }
  await removeUnreferencedFiles(rows)
}

/** What taking photos added to an entry back out writes: its slots without them, the hero again, and Include as it was. */
export function detachPatch(photoIds: BookItem['photo_ids'], r: AttachRecord): Partial<BookItem> {
  const gone = new Set(r.added)
  const photo_ids = (photoIds ?? []).filter((s) => !gone.has(s.photo_id))
  const patch: Partial<BookItem> = { photo_ids, hero_photo_id: heroIdFor(photo_ids) }
  if (!r.wasIncluded) patch.included = false
  return patch
}

/**
 * Takes placed photos off their pages again, leaving their book_photos rows
 * and files alone: each entry they joined is read fresh and loses only the
 * slots that were added (a skipped entry is skipped again), then the photo
 * pages made for them are deleted. Remove these (after an import) and Undo
 * (Place tray photos on their days) both use it. book_items only.
 */
export async function unplacePhotos(itemIds: string[], attached: AttachRecord[] = []): Promise<void> {
  for (const r of attached) {
    const { data, error } = await supabase.from('book_items').select('id, photo_ids').eq('id', r.itemId).maybeSingle()
    if (error) throw error
    if (!data) continue
    const patch = { ...detachPatch((data as Pick<BookItem, 'photo_ids'>).photo_ids, r), updated_at: new Date().toISOString() }
    const { error: e } = await supabase.from('book_items').update(patch).eq('id', r.itemId)
    if (e) throw e
  }
  for (let i = 0; i < itemIds.length; i += 100) {
    const { error } = await supabase.from('book_items').delete().in('id', itemIds.slice(i, i + 100)).eq('kind', 'custom')
    if (error) throw error
  }
}
