import { differenceInMinutes, format, parse } from 'date-fns'
import { whereLine } from './newBookPlan'

/**
 * Batch photo import, the pure part: capture dates, grouping into days,
 * duplicate flags (marks only), exact copies already in the book (by content
 * hash: never imported again, missing details filled in), the count lines
 * and storage estimates. No browser or network calls here,
 * so it can be checked in Node. The screen is src/views/BookImport.tsx.
 */

// The EXIF date helpers live in src/lib/exifTime.ts (journal uploads use them too).
export { EXIF_DATE_TAGS, captureTime, exifWallTime } from '../lib/exifTime'

/** "yyyy-MM-dd" of a local wall time. */
export function dayOf(wall: string): string {
  return wall.slice(0, 10)
}

/** A file's lastModified as a local date: a weak hint only (often the copy or download time). */
export function hintDay(lastModified: number | undefined): string | null {
  if (!lastModified) return null
  return format(new Date(lastModified), 'yyyy-MM-dd')
}

function wallDate(wall: string): Date {
  return parse(wall, "yyyy-MM-dd'T'HH:mm:ss", new Date())
}

/** The size of the 1600 px display copy the pipeline makes, as resizeImageSized rounds it. */
export function displayDims(w: number, h: number, maxEdge = 1600): { w: number; h: number } {
  const scale = Math.min(1, maxEdge / Math.max(w, h))
  return { w: Math.round(w * scale), h: Math.round(h * scale) }
}

/** Import's "Pages": one page per day, or a new page at a time gap (minutes). */
export const GAP_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: 'One page per day' },
  { value: 60, label: 'New page after a 1 hour gap' },
  { value: 180, label: 'New page after a 3 hour gap' },
]

/** Import's "Photos per page": Auto keeps one page per group, laid out automatically. */
export const PER_PAGE_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: 'Auto' },
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4' },
  { value: 6, label: '6' },
]

export interface PlanPhoto {
  key: string
  takenAt: string | null
}

export interface PlanGroup<P extends PlanPhoto = PlanPhoto> {
  /** Stable id: the day plus a part number. */
  key: string
  day: string
  /** 1-based part of the day when a day is split by time gaps, else 1. */
  part: number
  photos: P[]
}

/**
 * Dated photos grouped into days in capture order, one group per day. With
 * `gapMinutes`, a day is also split wherever two photos in a row are more
 * than that far apart. Undated photos are left out (the Undated pile).
 */
export function groupByDay<P extends PlanPhoto>(photos: P[], gapMinutes: number | null): PlanGroup<P>[] {
  const dated = photos.filter((p) => p.takenAt).sort((a, b) => (a.takenAt! < b.takenAt! ? -1 : a.takenAt! > b.takenAt! ? 1 : a.key < b.key ? -1 : 1))
  const groups: PlanGroup<P>[] = []
  let cur: PlanGroup<P> | null = null
  let last: string | null = null
  for (const p of dated) {
    const day = dayOf(p.takenAt!)
    const sameDay: boolean = !!cur && cur.day === day
    const gap = sameDay && gapMinutes !== null && last !== null ? differenceInMinutes(wallDate(p.takenAt!), wallDate(last)) > gapMinutes : false
    if (!cur || !sameDay || gap) {
      const part: number = sameDay && cur ? cur.part + 1 : 1
      cur = { key: `${day}#${part}`, day, part, photos: [] }
      groups.push(cur)
    }
    cur.photos.push(p)
    last = p.takenAt
  }
  return groups
}

// ── Duplicates ───────────────────────────────────────────────────────────────

export type DupKind = 'batch' | 'book' | 'other-book' | 'journal'

export const DUP_LABEL: Record<DupKind, string> = {
  batch: 'Picked twice',
  book: 'Already in this book',
  'other-book': 'Already in another book',
  journal: 'May already be in the journal',
}

export interface DupCandidate {
  key: string
  name: string
  size: number
  takenAt: string | null
  /** Display copy size (displayDims of the original), or null when the file could not be read. */
  dw: number | null
  dh: number | null
}

export interface ExistingBookPhoto {
  book_id: string
  original_name: string | null
  original_size: number | null
  taken_at: string | null
  width: number | null
  height: number | null
}

/** Postgres returns "2025-07-17T14:03:22" (or with a space); compare to the second. */
function sameWall(a: string | null, b: string | null): boolean {
  if (!a || !b) return false
  return a.replace(' ', 'T').slice(0, 19) === b.replace(' ', 'T').slice(0, 19)
}

/**
 * Likely duplicates, by the rules: same original name and size, or same
 * capture time and display size. Checked against earlier imports (this book
 * or another) and the rest of the batch. Flags only; nothing is dropped.
 */
export function bookDuplicates(cands: DupCandidate[], existing: ExistingBookPhoto[], bookId: string): Map<string, Set<DupKind>> {
  const out = new Map<string, Set<DupKind>>()
  const add = (k: string, kind: DupKind) => {
    const s = out.get(k) ?? new Set<DupKind>()
    s.add(kind)
    out.set(k, s)
  }
  const same = (c: DupCandidate, e: { name: string | null; size: number | null; takenAt: string | null; w: number | null; h: number | null }) =>
    (!!e.name && e.name === c.name && e.size === c.size) ||
    (sameWall(c.takenAt, e.takenAt) && c.dw !== null && c.dw === e.w && c.dh === e.h)
  for (const c of cands) {
    for (const e of existing) {
      if (same(c, { name: e.original_name, size: e.original_size, takenAt: e.taken_at, w: e.width, h: e.height })) {
        add(c.key, e.book_id === bookId ? 'book' : 'other-book')
      }
    }
  }
  for (let i = 0; i < cands.length; i++) {
    for (let j = i + 1; j < cands.length; j++) {
      const b = cands[j]
      if (same(cands[i], { name: b.name, size: b.size, takenAt: b.takenAt, w: b.dw, h: b.dh })) {
        add(cands[i].key, 'batch')
        add(b.key, 'batch')
      }
    }
  }
  return out
}

/** Journal photos on a day, for the weak journal check. */
export interface JournalPhotoLite {
  id: string
  date: string
  width: number | null
  height: number | null
}

/**
 * Journal photos that could be the same picture: same day and same display
 * size. Journal photos keep no capture time or file name, so this is weak;
 * the screen confirms a match by comparing tiny image fingerprints when it
 * can, and flags it as "may" either way.
 */
export function journalCandidates<J extends JournalPhotoLite>(c: DupCandidate, journal: J[]): J[] {
  if (!c.takenAt || c.dw === null) return []
  const day = dayOf(c.takenAt)
  return journal.filter((j) => j.date === day && j.width === c.dw && j.height === c.dh)
}

/** Bits that differ between two 64-bit difference hashes (hex strings). */
export function hamming(a: string, b: string): number {
  let d = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16)
    while (x) {
      d += x & 1
      x >>= 1
    }
  }
  return d
}

/** Two fingerprints this close are treated as the same picture. */
export const SAME_PICTURE_BITS = 10

/** A 64-bit difference hash from 9 x 8 grayscale values (row by row), as hex. */
export function dHashFromGray(gray: ArrayLike<number>): string {
  let hex = ''
  let nibble = 0
  let n = 0
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      nibble = (nibble << 1) | (gray[y * 9 + x] > gray[y * 9 + x + 1] ? 1 : 0)
      if (++n % 4 === 0) {
        hex += nibble.toString(16)
        nibble = 0
      }
    }
  }
  return hex
}

// ── Exact copies: the same file again (content_hash) ─────────────────────────

/**
 * A book photo as the exact-copy check reads it: its SHA-256 (`content_hash`,
 * set at upload and kept by Duplicate book) and the details a re-import can
 * fill in. ExistingBookPhoto (the looser checks) is a subset.
 */
export interface BookPhotoFacts extends ExistingBookPhoto {
  id: string
  content_hash: string | null
}

/** Details a re-imported file can fill in on a photo already in the book, in the order they are written. */
export const FILL_FIELDS = ['taken_at', 'original_name', 'original_size', 'width', 'height'] as const
export type FillField = (typeof FILL_FIELDS)[number]
export interface FillPatch {
  taken_at?: string
  original_name?: string
  original_size?: number
  width?: number
  height?: number
}

/** What the importer knows about a picked file (read before anything is uploaded). */
export interface FileFacts {
  key: string
  /** SHA-256 of the original file, or null when it could not be worked out. */
  hash: string | null
  name: string
  size: number
  /** Local wall time "yyyy-MM-ddTHH:mm:ss" from EXIF, or null. */
  takenAt: string | null
  /** Display copy size (displayDims of the original). */
  dw: number | null
  dh: number | null
}

/**
 * What the file can add to a stored copy: each field only when it is empty
 * on the stored photo and the file knows it. A value already set is never
 * in the patch, so it is never overwritten. The camera time is the EXIF wall
 * time string as read, never passed through a Date.
 */
export function fillFor(row: BookPhotoFacts, f: FileFacts): FillPatch {
  const out: FillPatch = {}
  if (row.taken_at == null && f.takenAt) out.taken_at = f.takenAt
  if (row.original_name == null && f.name) out.original_name = f.name
  if (row.original_size == null && f.size > 0) out.original_size = f.size
  if (row.width == null && f.dw != null) out.width = f.dw
  if (row.height == null && f.dh != null) out.height = f.dh
  return out
}

/** One stored copy to fill in, and what goes on it. */
export interface CopyFill {
  id: string
  patch: FillPatch
}

/** A picked file compared by content with this book's photos and the rest of the batch. */
export type SameFile =
  /** Not in this book and not picked earlier in this batch: imports as a new photo. */
  | { kind: 'new' }
  /**
   * Already in this book (same content hash): never imported again. The
   * first pick of it carries the fills (each stored copy with something to
   * add); a later pick of the same file has none.
   */
  | { kind: 'copy'; fills: CopyFill[] }
  /** The same file as an earlier pick (`lead`) that is not in this book: added once, with that pick. */
  | { kind: 'twin'; lead: string }

/**
 * Exact copies, by content hash: a file matches only this book's photos
 * (rows of other books, and journal photos, are never matched), and a file
 * picked twice in one batch is added once. Files without a hash import as new.
 */
export function sameFiles(files: FileFacts[], rows: BookPhotoFacts[], bookId: string): Map<string, SameFile> {
  const inBook = new Map<string, BookPhotoFacts[]>()
  for (const r of rows) {
    if (r.book_id !== bookId || !r.content_hash) continue
    inBook.set(r.content_hash, [...(inBook.get(r.content_hash) ?? []), r])
  }
  const firstPick = new Map<string, string>()
  const out = new Map<string, SameFile>()
  for (const f of files) {
    if (!f.hash) {
      out.set(f.key, { kind: 'new' })
      continue
    }
    const lead = firstPick.get(f.hash)
    const stored = inBook.get(f.hash)
    if (stored) {
      const fills = lead ? [] : stored.map((r) => ({ id: r.id, patch: fillFor(r, f) })).filter((x) => Object.keys(x.patch).length > 0)
      out.set(f.key, { kind: 'copy', fills })
    } else {
      out.set(f.key, lead ? { kind: 'twin', lead } : { kind: 'new' })
    }
    if (!lead) firstPick.set(f.hash, f.key)
  }
  return out
}

/** What became of a copy already in the book: from the fields per stored copy (planned or written). */
export type CopyStatus = 'time' | 'details' | 'nothing'
export function copyStatus(fields: string[][]): CopyStatus {
  if (fields.some((f) => f.includes('taken_at'))) return 'time'
  if (fields.some((f) => f.length > 0)) return 'details'
  return 'nothing'
}

/** Each picked photo's outcome, shown on the import summary. */
export type ImportStatus = 'added' | CopyStatus | 'twice' | 'skipped' | 'unreadable' | 'failed' | 'cancelled'

export const IMPORT_STATUS_LABEL: Record<ImportStatus, string> = {
  added: 'Added',
  time: 'Time added to an existing photo',
  details: 'Details added to an existing photo',
  nothing: 'Already there, nothing to add',
  twice: 'Picked twice, added once',
  skipped: 'Skipped',
  unreadable: "Couldn't read",
  failed: 'Failed',
  cancelled: 'Not imported (cancelled)',
}

/** A later pick of a file follows its first pick: added once, or skipped, failed or cancelled with it. */
export function twinStatus(lead: ImportStatus): ImportStatus {
  return lead === 'added' ? 'twice' : lead
}

/** What the plan says about copies before Import. */
export const COPY_PLAN_NOTE: Record<CopyStatus, string> = {
  time: 'Adds its camera time.',
  details: 'Adds missing details.',
  nothing: 'Nothing to add.',
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export interface CopyCounts {
  time: number
  details: number
  nothing: number
  /** After import only: copies whose update failed. */
  failed?: number
}

/**
 * The plan's count line: "Adds 40 photos on 12 pages. 3 are already in this
 * book: 2 will get their camera time, 1 has nothing to add."
 */
export function planLine(c: { photos: number; pages: number; tray: number; copies: CopyCounts; twice: number; attached?: number; entries?: number }): string {
  const attached = c.attached ?? 0
  let s =
    c.photos === 0
      ? 'Adds no new photos.'
      : attached
      ? `Adds ${plural(c.photos, 'photo', 'photos')}: ${whereLine({ attached, entries: c.entries ?? 0, pagePhotos: c.photos - attached - c.tray, pages: c.pages, tray: c.tray }, false)}.`
      : `Adds ${plural(c.photos, 'photo', 'photos')} on ${plural(c.pages, 'page', 'pages')}${c.tray ? `, ${c.tray} to the photo tray` : ''}.`
  const k = c.copies.time + c.copies.details + c.copies.nothing
  if (k > 0) {
    const parts = [
      c.copies.time ? `${c.copies.time} will get ${c.copies.time === 1 ? 'its' : 'their'} camera time` : '',
      c.copies.details ? `${c.copies.details} will get missing details` : '',
      c.copies.nothing ? `${plural(c.copies.nothing, 'has', 'have')} nothing to add` : '',
    ].filter(Boolean)
    s += ` ${plural(k, 'is', 'are')} already in this book: ${parts.join(', ')}.`
  }
  if (c.twice) s += ` ${c.twice} picked twice, added once.`
  return s
}

/**
 * The summary's count line: "Imported 40 photos into 12 pages. 3 were
 * already in this book: 2 got their camera time, 1 had nothing to add."
 */
export function doneLine(c: {
  imported: number
  pages: number
  cancelled: boolean
  copies: CopyCounts
  twice: number
  /** Photos that joined journal entries' pages, the entries, and the photos on photo pages (the rest are in the tray). */
  attached?: number
  entries?: number
  pagePhotos?: number
}): string {
  const attached = c.attached ?? 0
  const where = attached
    ? `: ${whereLine({ attached, entries: c.entries ?? 0, pagePhotos: c.pagePhotos ?? 0, pages: c.pages, tray: c.imported - attached - (c.pagePhotos ?? 0) }, true)}`
    : null
  let s = where !== null && c.imported > 0
    ? c.cancelled
      ? `Cancelled. ${plural(c.imported, 'photo was', 'photos were')} imported before you stopped${where}.`
      : `Imported ${plural(c.imported, 'photo', 'photos')}${where}.`
    : c.cancelled
    ? `Cancelled. ${plural(c.imported, 'photo was', 'photos were')} imported before you stopped${c.pages ? `, on ${plural(c.pages, 'page', 'pages')}` : ''}.`
    : c.imported === 0
    ? 'No new photos were imported.'
    : `Imported ${plural(c.imported, 'photo', 'photos')}${c.pages ? ` into ${plural(c.pages, 'page', 'pages')}` : ''}.`
  const failed = c.copies.failed ?? 0
  const k = c.copies.time + c.copies.details + c.copies.nothing + failed
  if (k > 0) {
    const parts = [
      c.copies.time ? `${c.copies.time} got ${c.copies.time === 1 ? 'its' : 'their'} camera time` : '',
      c.copies.details ? `${c.copies.details} got missing details` : '',
      c.copies.nothing ? `${c.copies.nothing} had nothing to add` : '',
      failed ? `${failed} could not be updated` : '',
    ].filter(Boolean)
    s += ` ${plural(k, 'was', 'were')} already in this book: ${parts.join(', ')}.`
  }
  if (c.twice) s += ` ${c.twice} picked twice, added once.`
  return s
}

// ── Storage ──────────────────────────────────────────────────────────────────

/** Rough stored bytes per imported photo when this book has none to average yet. */
export const DEFAULT_DISPLAY_BYTES = 300 * 1024
export const DEFAULT_PRINT_BYTES = 1300 * 1024
export const DEFAULT_THUMB_BYTES = 20 * 1024

/** A large import: the screen asks for a confirming tap first. */
export const LARGE_IMPORT_PHOTOS = 150
export const LARGE_IMPORT_BYTES = 300 * 1024 * 1024

/**
 * Estimated storage for an import: a display copy and a thumbnail for every
 * photo, plus a print copy when the original is larger than 1600 px.
 */
export function estimateBytes(
  photos: { longEdge: number | null }[],
  avg: { display: number; print: number; thumb: number } = { display: DEFAULT_DISPLAY_BYTES, print: DEFAULT_PRINT_BYTES, thumb: DEFAULT_THUMB_BYTES },
): number {
  let total = 0
  for (const p of photos) total += avg.display + avg.thumb + ((p.longEdge ?? 0) > 1600 ? avg.print : 0)
  return total
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}
