import type { Book } from '../types'
import type { CoverStyle, CoverData } from './layouts'
import { bookDateLine } from './layouts/cover'
import { DEFAULT_THEME, authorMarks, bookTheme } from './tokens'
import { cleanText } from './str'
import type { BookWording } from '../hooks/useBooks'
import type { BookPhoto, ItemView } from './model'
import type { PagePhoto } from './paginate'

function asSlot(photo: BookPhoto | undefined): PagePhoto | undefined {
  return photo ? { photo, focalX: 0.5, focalY: 0.5, zoom: 1 } : undefined
}

function heroOf(v: ItemView | undefined): BookPhoto | undefined {
  if (!v) return undefined
  return v.photos.find((p) => p.photo.id === v.item.hero_photo_id)?.photo ?? v.photos[0]?.photo
}

function lastSentence(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const parts = flat.match(/[^.!?]+[.!?]+/g)
  const s = (parts ? parts[parts.length - 1] : flat).trim()
  return s.length > 160 ? s.slice(0, 157).trimEnd() + '...' : s
}

export const DEFAULT_COVER_TITLE = 'The Kristory'
export const DEFAULT_BYLINE = 'Chris & Krista'

/** What bookWording() reads. Every field may be missing or null (an old row reads as empty). */
export type BookWordingFields = {
  [K in 'title' | 'cover_title' | 'subtitle' | 'byline' | 'dedication' | 'cover_date_line' | 'theme' | 'date_from' | 'date_to' | 'author_marks']?:
    | Book[K]
    | null
}

/** The words a book prints on its covers, title page and dedication. */
export function bookWording(book: BookWordingFields): Pick<CoverData, 'title' | 'subtitle' | 'byline' | 'dateLine' | 'dedication' | 'theme' | 'marks'> {
  return {
    title: cleanText(book.cover_title) || cleanText(book.title),
    subtitle: cleanText(book.subtitle),
    byline: cleanText(book.byline),
    // Null or missing: derived from the dates. '' or anything else: as written.
    dateLine: book.cover_date_line == null ? bookDateLine(book.date_from, book.date_to) : cleanText(book.cover_date_line),
    dedication: cleanText(book.dedication),
    theme: cleanText(book.theme) || DEFAULT_THEME,
    marks: authorMarks(book.author_marks),
  }
}

/**
 * What the title page and covers show. cover_choice wins; otherwise the
 * front photo is the first included day's hero, the back photo the last
 * one's, and the back line is the last sentence of the last day.
 */
export function buildCoverData(book: Book, views: ItemView[], photoById: Map<string, BookPhoto>): { cover: CoverData; style: CoverStyle } {
  const choice = book.cover_choice ?? {}
  const included = views.filter((v) => v.item.included)
  const withPhotos = included.filter((v) => v.photos.length > 0)
  const front = (choice.photo_id ? photoById.get(choice.photo_id) : undefined) ?? heroOf(withPhotos[0])
  const back =
    (choice.back_photo_id ? photoById.get(choice.back_photo_id) : undefined) ??
    heroOf([...withPhotos].reverse().find((v) => heroOf(v)?.id !== front?.id)) ??
    front
  const lastText = [...included].reverse().find((v) => v.words > 0)
  return {
    style: choice.style === 'a' || choice.style === 'b' ? choice.style : bookTheme(book.theme).coverStyle,
    cover: {
      ...bookWording(book),
      frontPhoto: asSlot(front),
      backPhoto: asSlot(back),
      backQuote: choice.back_quote || (lastText ? lastSentence(lastText.sections.map((s) => s.visible).join(' ')) : ''),
    },
  }
}

/** The form's starting values; a missing column (an old row) reads as null, never undefined. */
export function wordingOf(book: Partial<Book>): BookWording {
  return {
    cover_title: book.cover_title ?? null,
    subtitle: book.subtitle ?? '',
    byline: book.byline ?? '',
    dedication: book.dedication ?? null,
    cover_date_line: book.cover_date_line ?? null,
    author_marks: authorMarks(book.author_marks),
  }
}
