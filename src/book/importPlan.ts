import { differenceInMinutes, format, parse } from 'date-fns'

/**
 * Batch photo import, the pure part: capture dates, grouping into days,
 * duplicate flags and storage estimates. No browser or network calls here,
 * so it can be checked in Node. The screen is src/views/BookImport.tsx.
 */

/** EXIF date tags, best first. DateTimeOriginal is when the shutter fired. */
export const EXIF_DATE_TAGS = ['DateTimeOriginal', 'CreateDate', 'DateTimeDigitized'] as const

/**
 * An EXIF date ("2025:07:17 14:03:22", read with reviveValues off so it is
 * never turned into a UTC Date) as local wall time "2025-07-17T14:03:22".
 * Null for missing, zeroed or malformed values.
 */
export function exifWallTime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const m = raw.trim().match(/^(\d{4})[:\-/](\d{2})[:\-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/)
  if (!m) return null
  const [, y, mo, d, h, mi, s] = m
  const year = Number(y)
  const month = Number(mo)
  const day = Number(d)
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31 || Number(h) > 23 || Number(mi) > 59) return null
  // Rejects dates like Feb 30 (parse would roll them over).
  const probe = parse(`${y}-${mo}-${d}`, 'yyyy-MM-dd', new Date())
  if (Number.isNaN(probe.getTime()) || format(probe, 'yyyy-MM-dd') !== `${y}-${mo}-${d}`) return null
  return `${y}-${mo}-${d}T${h}:${mi}:${s ?? '00'}`
}

/** The first usable date among the EXIF tags. */
export function captureTime(tags: Record<string, unknown> | null | undefined): string | null {
  if (!tags) return null
  for (const t of EXIF_DATE_TAGS) {
    const w = exifWallTime(tags[t])
    if (w) return w
  }
  return null
}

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
