import { format, parse } from 'date-fns'

/**
 * Capture times from a photo's EXIF, kept as the camera's local wall time
 * ("2025-07-17T14:35:00"). The value is read as a plain string
 * (reviveValues off) and never goes through a JavaScript Date, so it is
 * never shifted through UTC. Stored in entry_photos.taken_at (046, new
 * journal uploads) and book_photos.taken_at (batch import, the book's photo
 * tray); both are timestamp without time zone.
 *
 * exifr is bundled and loaded on demand (its own chunk, precached by the
 * service worker), never from a CDN.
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

/** How long an upload waits for EXIF once its resize is done; past that the photo saves with no time. */
export const EXIF_GRACE_MS = 250

export type ExifParse = (file: Blob, options: { pick: string[]; reviveValues: boolean }) => Promise<Record<string, unknown> | null | undefined>

/**
 * The capture time in a file's EXIF, or null. Never rejects: a file with no
 * EXIF, unreadable EXIF, a parser error or a chunk that fails to load all
 * give null. `parse` is for tests; the app uses exifr.
 */
export async function readTakenAt(file: Blob, parse?: ExifParse): Promise<string | null> {
  try {
    const run = parse ?? ((await import('exifr')).default.parse as unknown as ExifParse)
    return captureTime(await run(file, { pick: [...EXIF_DATE_TAGS], reviveValues: false }))
  } catch {
    return null
  }
}

/**
 * Waits for `work` (the resize), then for the EXIF read for at most
 * `graceMs` more: the read runs alongside the resize, so a slow, failing or
 * missing EXIF never holds the upload up. The time is null when it is not
 * there by then. Rejects only when `work` does.
 */
export async function withTakenAt<T>(exif: Promise<string | null>, work: Promise<T>, graceMs = EXIF_GRACE_MS): Promise<{ result: T; takenAt: string | null }> {
  const result = await work
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), graceMs)
  })
  const takenAt = await Promise.race([exif.catch(() => null), late])
  clearTimeout(timer)
  return { result, takenAt }
}
