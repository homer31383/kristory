import { differenceInCalendarDays, format, parse } from 'date-fns'
import type { PagePhoto } from '../paginate'
import type { AuthorMarks } from '../tokens'
import type { EdgeSafety } from '../edge'
import type { CoverSide } from '../coverLook'

/** What the title page, dedication and covers show. Built in src/book/cover.ts. */
export interface CoverData {
  /** The script wordmark, e.g. "The Kristory". */
  title: string
  /** Under the wordmark, e.g. "Summer 2025"; empty shows nothing. */
  subtitle: string
  /** Small caps names, e.g. "Chris & Krista"; empty shows nothing. */
  byline: string
  /** e.g. "March to June 2025"; empty shows nothing. */
  dateLine: string
  /** The dedication page's text; empty means the book has none. */
  dedication: string
  /** A key of THEMES in src/book/tokens.ts. */
  theme: string
  /** How pages mark who wrote what (book_books.author_marks). */
  marks: AuthorMarks
  frontPhoto?: PagePhoto
  backPhoto?: PagePhoto
  /** How strongly each cover's photo shows on style B, percent opacity (0 to 100: to 60 faint, above it in color); missing: 15. */
  frontStrength?: number
  backStrength?: number
  /** Photo-only covers (coverLook.ts): style A's photo, text switches, decoration and scrim; missing: as designed. */
  frontSide?: CoverSide
  backSide?: CoverSide
  /** The back cover line. */
  backQuote: string
  /** The cover title's font (058); missing: 'cover', the cover as designed. */
  titleFont?: 'cover' | 'script'
  /** With titleFont 'script': the subtitle in the script too (style A; style B's subtitle is already script). */
  subtitleScript?: boolean
  /** The book's Edge safety (048); missing: 'off'. Strict brings the faint cover photo and the decorations inside the 0.25 in line. */
  edge?: EdgeSafety
}

/** Style B's cover photo strength (percent opacity) before anyone sets one, and the most it may be (100: the photo in full, 2026-12-12; was 60). */
export const COVER_STRENGTH_DEFAULT = 15
export const COVER_STRENGTH_MAX = 100

/** "July 16 to 21, 2025", "July 28 to August 3, 2025", or across years. */
export function dateRangeLabel(from: string | null | undefined, to: string | null | undefined): string {
  if (!from || !to) return ''
  const a = parse(from, 'yyyy-MM-dd', new Date())
  const b = parse(to, 'yyyy-MM-dd', new Date())
  if (from === to) return format(a, 'MMMM d, yyyy')
  if (a.getFullYear() !== b.getFullYear()) return `${format(a, 'MMMM d, yyyy')} to ${format(b, 'MMMM d, yyyy')}`
  if (a.getMonth() !== b.getMonth()) return `${format(a, 'MMMM d')} to ${format(b, 'MMMM d, yyyy')}`
  return `${format(a, 'MMMM d')} to ${format(b, 'd, yyyy')}`
}

/**
 * The cover date line for a book's range: the exact days for a month or
 * less ("July 16 to 21, 2025"), else months ("March to June 2025"), whole
 * years as years ("2025", "2024 to 2025"). Empty without both dates.
 */
export function bookDateLine(from: string | null | undefined, to: string | null | undefined): string {
  if (!from || !to || from > to) return ''
  const a = parse(from, 'yyyy-MM-dd', new Date())
  const b = parse(to, 'yyyy-MM-dd', new Date())
  if (differenceInCalendarDays(b, a) <= 31) return dateRangeLabel(from, to)
  const wholeYears = a.getMonth() === 0 && a.getDate() === 1 && b.getMonth() === 11 && b.getDate() === 31
  const y1 = a.getFullYear()
  const y2 = b.getFullYear()
  if (wholeYears) return y1 === y2 ? String(y1) : `${y1} to ${y2}`
  if (y1 === y2) return a.getMonth() === b.getMonth() ? format(a, 'MMMM yyyy') : `${format(a, 'MMMM')} to ${format(b, 'MMMM yyyy')}`
  return `${format(a, 'MMMM yyyy')} to ${format(b, 'MMMM yyyy')}`
}
