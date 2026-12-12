import { cleanTextPlace } from './coverPlace'
import type { Book, BookCoverChoice, BookCoverLook, BookCoverPlaces, CoverTextKey } from '../types'
import type { CoverStyle, CoverData } from './layouts'
import { COVER_STRENGTH_DEFAULT, COVER_STRENGTH_MAX, bookDateLine } from './layouts/cover'
import { DEFAULT_THEME, authorMarks, bookTheme } from './tokens'
import { cleanText } from './str'
import type { BookWording } from '../hooks/useBooks'
import type { BookPhoto, ItemView } from './model'
import type { PagePhoto, Pagination } from './paginate'
import { tokensText } from './text'
import { edgeSafety } from './edge'
import { titleFont } from './scriptFit'
import { COVER_TEXTS, isCoverText, isStrong, type CoverSide } from './coverLook'
import { focalOf } from './faceCrop'

/** One cover's photo look with every default filled in. */
export interface CoverLook {
  focalX: number
  focalY: number
  /** Style B's photo, percent opacity, 0 to 100. */
  strength: number
  none: boolean
  /** Style A's photo, percent opacity, 0 to 100 (0: none, as designed). */
  aStrength: number
  /** Words turned off (coverLook.ts). */
  textOff: CoverTextKey[]
  decor: boolean
  scrim: boolean
  /** A focal point was set (stored); else a strong photo with faces centers on them. */
  focalSet: boolean
  /** Text moved and sized per cover style (coverPlace.ts); undefined: as designed. */
  place?: { a?: BookCoverPlaces; b?: BookCoverPlaces }
}

const num = (v: unknown, fallback: number, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback

/** A stored look (missing, null, an old row or a bad value) read with its defaults. */
export function coverLook(look: BookCoverLook | null | undefined): CoverLook {
  return {
    focalX: num(look?.focal_x, 0.5, 0, 1),
    focalY: num(look?.focal_y, 0.5, 0, 1),
    strength: Math.round(num(look?.strength, COVER_STRENGTH_DEFAULT, 0, COVER_STRENGTH_MAX)),
    none: look?.none === true,
    aStrength: Math.round(num(look?.a_strength, 0, 0, 100)),
    textOff: Array.isArray(look?.text_off) ? [...new Set(look.text_off.filter(isCoverText))] : [],
    decor: look?.decor_off !== true,
    scrim: look?.scrim_off !== true,
    focalSet: typeof look?.focal_x === 'number' || typeof look?.focal_y === 'number',
    place: cleanTextPlace(look?.text_place),
  }
}

/** The stored form of a look: keys at their default are left out; all defaults is undefined. */
export function storedLook(look: CoverLook): BookCoverLook | undefined {
  const out: BookCoverLook = {}
  if (look.focalX !== 0.5) out.focal_x = Math.round(look.focalX * 1000) / 1000
  if (look.focalY !== 0.5) out.focal_y = Math.round(look.focalY * 1000) / 1000
  if (look.strength !== COVER_STRENGTH_DEFAULT) out.strength = look.strength
  if (look.none) out.none = true
  if (look.aStrength) out.a_strength = look.aStrength
  if (look.textOff?.length) out.text_off = [...look.textOff]
  if (look.decor === false) out.decor_off = true
  if (look.scrim === false) out.scrim_off = true
  const place = cleanTextPlace(look.place)
  if (place) out.text_place = place
  return Object.keys(out).length ? out : undefined
}

function asSlot(photo: BookPhoto | undefined, look: CoverLook, strong: boolean): PagePhoto | undefined {
  if (!photo || look.none) return undefined
  // A strong photo (photo-only covers) with no focal point set centers on its faces (052) for the square cover.
  if (strong && !look.focalSet && photo.face) return { photo, ...focalOf({ photo, focalX: look.focalX, focalY: look.focalY, zoom: 1, face: photo.face }, 672, 672), zoom: 1 }
  return { photo, focalX: look.focalX, focalY: look.focalY, zoom: 1 }
}

/** The new keys of one side as the layouts read them; undefined while the side is as designed. */
export function coverSide(look: CoverLook, which: 'front' | 'back'): CoverSide | undefined {
  const off = look.textOff.filter((k) => COVER_TEXTS[which].includes(k))
  const place = cleanTextPlace(look.place)
  if (!look.aStrength && !off.length && look.decor && look.scrim && !place) return undefined
  return { a: look.aStrength, off, decor: look.decor, scrim: look.scrim, ...(place ? { place } : {}) }
}

/** The strength the cover style prints this side's photo at. */
export const styleStrength = (look: CoverLook, style: CoverStyle) => (style === 'a' ? look.aStrength : look.strength)

/** Pages left out of the book (050), from the pagination: their photos and words print nowhere, so automatic covers never use them. */
export type CoverLeftOut = Pick<Pagination, 'leftOutPhotos' | 'leftOutWords' | 'allByItem'>

/** An item's photos that print (all of them when nothing of it is left out). */
const printedPhotos = (v: ItemView, left?: CoverLeftOut) => {
  const out = left?.leftOutPhotos.get(v.item.id)
  return out ? v.photos.filter((p) => !out.has(p.photo.id)) : v.photos
}

function heroOf(v: ItemView | undefined, left?: CoverLeftOut): BookPhoto | undefined {
  if (!v) return undefined
  const photos = printedPhotos(v, left)
  return photos.find((p) => p.photo.id === v.item.hero_photo_id)?.photo ?? photos[0]?.photo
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
  [K in 'title' | 'cover_title' | 'subtitle' | 'byline' | 'dedication' | 'cover_date_line' | 'theme' | 'date_from' | 'date_to' | 'author_marks' | 'cover_title_font' | 'cover_subtitle_script']?:
    | Book[K]
    | null
}

/** The words a book prints on its covers, title page and dedication. */
export function bookWording(book: BookWordingFields): Pick<CoverData, 'title' | 'subtitle' | 'byline' | 'dateLine' | 'dedication' | 'theme' | 'marks' | 'titleFont' | 'subtitleScript'> {
  const font = titleFont(book.cover_title_font)
  return {
    title: cleanText(book.cover_title) || cleanText(book.title),
    subtitle: cleanText(book.subtitle),
    byline: cleanText(book.byline),
    // Null or missing: derived from the dates. '' or anything else: as written.
    dateLine: book.cover_date_line == null ? bookDateLine(book.date_from, book.date_to) : cleanText(book.cover_date_line),
    dedication: cleanText(book.dedication),
    theme: cleanText(book.theme) || DEFAULT_THEME,
    marks: authorMarks(book.author_marks),
    // 058: only a book set to the script carries the keys, so every other cover's data is exactly as before.
    ...(font === 'script' ? { titleFont: font, subtitleScript: book.cover_subtitle_script === true } : {}),
  }
}

/**
 * The photo each cover would use, before "No photo": the chosen one when it
 * still exists, else the automatic one (front: the first included day's
 * hero; back: the last included day's hero that is not the front's, else
 * the front's). `auto` says which were automatic.
 */
export function coverPhotos(
  choice: BookCoverChoice | null | undefined,
  views: ItemView[],
  photoById: Map<string, BookPhoto>,
  left?: CoverLeftOut,
): { front?: BookPhoto; back?: BookPhoto; autoFront: boolean; autoBack: boolean } {
  const withPhotos = views.filter((v) => v.item.included && printedPhotos(v, left).length > 0)
  // A chosen photo turned on a page (rotate.ts) prints turned on the cover too.
  const placed = (p: BookPhoto | undefined) => (p ? views.flatMap((v) => v.photos).find((x) => x.photo.id === p.id && x.photo.turn)?.photo ?? p : p)
  const chosenFront = placed(choice?.photo_id ? photoById.get(choice.photo_id) : undefined)
  const front = chosenFront ?? heroOf(withPhotos[0], left)
  const chosenBack = placed(choice?.back_photo_id ? photoById.get(choice.back_photo_id) : undefined)
  const back = chosenBack ?? heroOf([...withPhotos].reverse().find((v) => heroOf(v, left)?.id !== front?.id), left) ?? front
  return { front, back, autoFront: !chosenFront, autoBack: !chosenBack }
}

/**
 * What the title page and covers show. cover_choice wins; otherwise the
 * front photo is the first included day's hero, the back photo the last
 * one's, and the back line is the last sentence of the last day. Each
 * cover's focal point, strength and "No photo" come from cover_choice.front
 * and .back (defaults: centered, 15 percent, a photo).
 */
export function buildCoverData(
  book: Book,
  views: ItemView[],
  photoById: Map<string, BookPhoto>,
  left?: CoverLeftOut,
): { cover: CoverData; style: CoverStyle } {
  const choice = book.cover_choice ?? {}
  const included = views.filter((v) => v.item.included)
  const { front, back } = coverPhotos(choice, views, photoById, left)
  const frontLook = coverLook(choice.front)
  const backLook = coverLook(choice.back)
  const style: CoverStyle = choice.style === 'a' || choice.style === 'b' ? choice.style : bookTheme(book.theme).coverStyle
  const frontSide = coverSide(frontLook, 'front')
  const backSide = coverSide(backLook, 'back')
  // The back line: the last sentence that prints (050: not from a left-out page).
  const printedWords = (v: ItemView) => v.words - (left?.leftOutWords.get(v.item.id) ?? 0)
  const lastText = [...included].reverse().find((v) => printedWords(v) > 0)
  const lastWords = !lastText
    ? ''
    : left?.leftOutWords.get(lastText.item.id)
      ? (left.allByItem.get(lastText.item.id) ?? [])
          .filter((p) => !p.leftOut)
          .flatMap((p) => p.blocks.map((b) => tokensText(b.tokens)))
          .join(' ')
      : lastText.sections.map((s) => s.visible).join(' ')
  return {
    style,
    cover: {
      ...bookWording(book),
      frontPhoto: asSlot(front, frontLook, isStrong(styleStrength(frontLook, style))),
      backPhoto: asSlot(back, backLook, isStrong(styleStrength(backLook, style))),
      frontStrength: frontLook.strength,
      backStrength: backLook.strength,
      // Photo-only covers: only a side that changes something new carries its keys, so every other cover's data is as before.
      ...(frontSide ? { frontSide } : {}),
      ...(backSide ? { backSide } : {}),
      backQuote: choice.back_quote || (lastWords ? lastSentence(lastWords) : ''),
      edge: edgeSafety(book.edge_safety),
    },
  }
}

/** The cover photo keys book settings edits. */
export type CoverPhotoChoice = Pick<BookCoverChoice, 'style' | 'photo_id' | 'back_photo_id' | 'front' | 'back'>

/** The book's cover_choice with the settings screen's photo choices on it; every other key (back_quote, ...) kept. */
export function withCoverPhotos(latest: BookCoverChoice | null | undefined, draft: CoverPhotoChoice): BookCoverChoice {
  const out: BookCoverChoice = { ...(latest ?? {}), photo_id: draft.photo_id ?? null, back_photo_id: draft.back_photo_id ?? null }
  if (draft.style) out.style = draft.style
  if (draft.front) out.front = draft.front
  else delete out.front
  if (draft.back) out.back = draft.back
  else delete out.back
  return out
}

/** Duplicate book: the copy's cover_choice with book photo ids pointing at the copy's rows; every other key kept. */
export function remapCoverChoice(
  choice: BookCoverChoice | null | undefined,
  remap: (id: string | null | undefined) => string | null | undefined,
): BookCoverChoice | null {
  if (!choice) return null
  return { ...choice, photo_id: remap(choice.photo_id) ?? null, back_photo_id: remap(choice.back_photo_id) ?? null }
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
    cover_title_font: titleFont(book.cover_title_font),
    cover_subtitle_script: book.cover_subtitle_script === true,
  }
}
