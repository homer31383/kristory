import { supabase } from '../lib/supabase'
import { getStorageUrl } from '../lib/helpers'
import type { BookItem, BookPhotoRow } from '../types'
import { keyForDate } from './custom'
import { bookPhotoKey } from './model'
import { dHashFromGray, type ExistingBookPhoto, type JournalPhotoLite } from './importPlan'

/** Batch photo import, the network and canvas part. The rules are in importPlan.ts. */

const BUCKET = 'kristory-photos'
const PAGE = 1000

/** Every earlier import in every book, for the duplicate check (household only, through RLS). */
export async function fetchExistingBookPhotos(): Promise<ExistingBookPhoto[]> {
  const out: ExistingBookPhoto[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('book_photos')
      .select('book_id, original_name, original_size, taken_at, width, height')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...((data ?? []) as ExistingBookPhoto[]))
    if ((data ?? []).length < PAGE) return out
  }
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
): Promise<string[]> {
  const local = [...items]
  const ids: string[] = []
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

/**
 * "Remove these": deletes the pages and photos an import made, then their
 * files. The files are new to this import, so nothing else uses them.
 */
export async function removeImport(itemIds: string[], rows: BookPhotoRow[]): Promise<void> {
  for (let i = 0; i < itemIds.length; i += 100) {
    const { error } = await supabase.from('book_items').delete().in('id', itemIds.slice(i, i + 100)).eq('kind', 'custom')
    if (error) throw error
  }
  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await supabase.from('book_photos').delete().in('id', rows.slice(i, i + 100).map((r) => r.id))
    if (error) throw error
  }
  const files = rows.flatMap((r) => [r.path, r.print_path, r.thumb_path].filter((p): p is string => !!p))
  for (let i = 0; i < files.length; i += 100) {
    const { error } = await supabase.storage.from(BUCKET).remove(files.slice(i, i + 100))
    if (error) console.error('[import] Could not remove files:', error.message)
  }
}
