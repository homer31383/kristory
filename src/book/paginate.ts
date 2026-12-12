import { format, parse } from 'date-fns'
import type { Book, BookCombine, BookItem, BookPageLayout, BookPhotoSlot } from '../types'
import {
  DPI_HARD,
  DPI_SOFT,
  LAYOUTS,
  MAX_PAGE_PHOTOS,
  MIN_PHOTO_PX,
  PAGE_WIDTH_PX,
  chooseLayout,
  isEntryLayout,
  slotInches,
  templatesFor,
  trimInches,
  type LayoutId,
} from './catalog'
import { tokensText, type Token } from './text'
import { TYPE, authorMarks } from './tokens'
import { CROP_HARD, CROP_SOFT, DEFAULT_FOCAL, clampZoom, cropLabel, photoBox, cropReading, shownDpi, visibleRegion, type CropReading } from './crop'
import { coverScale } from './rotate'
import { SIZE_STEP, longTextLimit, scaledPx, sizePages, textFactorAt } from './textSize'

type SizeAt = ReturnType<typeof textFactorAt>
import {
  isPortrait,
  photoPixels,
  type AuthorKey,
  type BookPhoto,
  type BookTrip,
  type ItemSegment,
  type ItemView,
} from './model'
import { isPhotoPage, pageOf } from './photoPages'
import { printedSeg, segCaption, segOf } from './breaks'
import { applyPageLayouts, type PageLayoutState } from './pageLayouts'
import { CAPTION_BAND_PX, CAPTION_FONT_PX, captionCut, captionPlace, photoCaption, type CaptionPlace } from './captions'
import { applySizes, unusedSizes, type EmptySlots, type PageSizes } from './sizes'
import { colorPages, type PageColor } from './pageColor'
import { frontMatterOf, dedicationPercent, sharedFit, stepBackPercent, type FrontMatterState } from './frontMatter'
import { bookDateLine } from './layouts/cover'
import { cleanText } from './str'
import { edgeSafety, labelSpot, pagePhotoPx, pageSlot, type EdgeSafety, type LabelSpot } from './edge'
import { cmpPos, inLeftOut, rangeAt, stopsOf, type TextPos } from './leftOutRanges'
import { apartGroup, runFrom, tripsInForce, type CombinedGroup, type CombinedPhoto } from './combine'
import { bandCap, combinedRectsPx, lookOf, type CombinedLook } from './combinedLook'
import { focalOf, type FaceBox } from './faceCrop'
import { AUTO_CROP_LIMIT, bestArrangement, bestTemplate, facesShow, type SlotScore } from './templateChoice'
import { planPhotoDays, type PdPlan } from './photoDays'
import { chapterView, fillChapterPages, isChapterPage, type ChapterPageView } from './chapterPage'

/**
 * Pages are never stored. This turns the book's items into pages, the same
 * way for the review, preview, print and export screens. Page 1 is a right
 * hand page, so odd pages are right and even pages are left. Covers are not
 * numbered pages; see src/book/layouts/.
 */

export type PageKind = 'title' | 'dedication' | 'chapter' | 'entry' | 'continued' | 'blank'

export interface PageBlock {
  sectionId: string
  author: AuthorKey | null
  tokens: Token[]
}

export interface PagePhoto {
  photo: BookPhoto
  focalX: number
  focalY: number
  /** Fit zoom, 1 (fill) to 0 (whole photo on a mat); see src/book/crop.ts. */
  zoom: number
  /** What prints with the photo (its caption, its time, or both; src/book/captions.ts); missing: nothing. */
  caption?: string | null
  /** Where the caption goes, set by BookPageView from the slot (captionPlace()); missing: by the page's tone. */
  captionAt?: CaptionPlace
  /** A corner caption's corner and distances, set by BookPageView (labelSpot() in edge.ts); missing: bottom right, LABEL_INSET_PX. */
  label?: LabelSpot
  /** "Bleed on purpose" (BookPhotoSlot.bleed): under Safe margins the photo runs off the edge as designed. */
  bleed?: boolean
  /**
   * The photo's faces (052) when its slot has no focal point set by hand:
   * it prints centered on them for the box it prints in (faceCrop.ts
   * focalOf()), and focalX and focalY are not used.
   */
  face?: FaceBox | null
  /** On a combined page (051): the day the photo belongs to, printed as a chip on it ("Jul 17"). */
  chip?: string
}

/** One day on a two-quiet page. */
export interface QuietHalf {
  itemId: string
  entryDate: string
  /** The entry's book-only title and date line (045). */
  heading?: string | null
  dateLine?: string | null
  badges: AuthorKey[]
  blocks: PageBlock[]
  /** Combined days (051): the day's text runs on from the page before ("continued" after its weekday). */
  continued?: boolean
  /** Combined days, style B: the day's photo (an index into the page's photos), printed beside its text. */
  photo?: number
  /** Combined days: a photo page that is a day of its own (no title, no words): no heading, only its photos. */
  bare?: boolean
}

export interface BookPage {
  /**
   * A version of the book (Stage 4) only: this page's layout was picked by hand in the master (locked), so it
   * keeps it when photos drop out (they share the space). Never set on the master's pages.
   */
  locked?: boolean
  number: number
  side: 'left' | 'right'
  kind: PageKind
  layout: LayoutId
  itemIds: string[]
  /** Photos in slot order. */
  photoIds: string[]
  photos: PagePhoto[]
  blocks: PageBlock[]
  entryDate?: string
  badges: AuthorKey[]
  facts: { label: string; value: string }[]
  caption?: string | null
  quote?: string | null
  dropCap?: boolean
  /** Folio label: the trip, the custom chapter, or the month. */
  chapter: string
  /** A custom page's title, or a journal entry's book-only title (045), shown in the header in place of the date. */
  heading?: string | null
  /** A journal entry's book-only date line (045): replaces the date; '' prints none; null or absent, the date. */
  dateLine?: string | null
  /** What an opener page prints: trip openers and custom chapter dividers. */
  opener?: { label: string; title: string; dateLine: string }
  /**
   * A chapter page (059, src/book/chapterPage.ts): its title, subtitle, intro and "What's next" rows, filled in
   * once the book is laid out (fillChapterPages()). Missing on every other page, chapter dividers included.
   */
  chapterPage?: ChapterPageView
  milestone?: { title: string } | null
  trip?: BookTrip
  quiet?: QuietHalf[]
  /** A combined page's look (051, combinedLook.ts): the photo band, a row per day, or a page the text runs onto. */
  combo?: CombinedLook
  /**
   * Body type scale under 1 when the page was set slightly smaller so a
   * short overflow fits (never under TYPE.bodyMinSize).
   */
  textScale?: number
  /** True for blanks the paginator added for side rules or an even count. */
  auto?: boolean
  /**
   * A photo template picked automatically by shape (templateChoice.ts, with
   * "Use the new templates automatically", 052): a photo cut by more than
   * AUTO_CROP_LIMIT gets the crop flag (elsewhere CROP_SOFT).
   */
  autoTemplate?: boolean
  /**
   * "Arrange photos to fit" (053), on a page with autoTemplate: 'arranged'
   * when its photos print in another order than the stored one (photos and
   * photoIds are in the printed order), 'kept' when "Keep my order" is on for
   * the page. Missing: the stored order and nothing to say.
   */
  arrange?: 'arranged' | 'kept'
  /** The item's segment this page belongs to (044, page breaks; 0 without breaks). */
  seg?: number
  /** The page's position within its segment, 0 based (per-page layouts key on it, 043). */
  segPage?: number
  /** The book's Edge safety (048, src/book/edge.ts); missing: 'off'. */
  edge?: EdgeSafety
  /**
   * Photo sizes picked by hand (049, src/book/sizes.ts), resolved for this
   * page; missing or null: as designed. Set after the page is laid out
   * (applySizes()), so they never change the words on it.
   */
  sizes?: PageSizes | null
  /**
   * A layout with more slots than the page has photos: its empty slots
   * share their space with the photos ('share', the default; sizes.share
   * holds the photo count) or print empty in the page color ('blank', the
   * soft flag "Empty photo space"). Null or missing: a photo for every slot.
   * Set with the sizes (applySizes()).
   */
  emptySlots?: EmptySlots | null
  /**
   * Left out of the printed book (050, src/book/leaveOut.ts): laid out in its
   * place, so no other page changes, but never printed, numbered or counted.
   * Only Pagination.leftOut holds these; `number` is 0.
   */
  leftOut?: boolean
  /**
   * The page's color picked by hand or by "Mix up the colors" (056,
   * src/book/pageColor.ts); missing: its layout's own. Set after the page is
   * laid out (colorPages()), so it never changes what prints where.
   */
  color?: PageColor
  /** The color is a suggestion of "Mix up the colors" (it may change it again). */
  colorMix?: boolean
  /**
   * Text sizes (060, src/book/textSize.ts): the journal text and caption
   * factors (effective percent / 100) when not 1. The journal text is set
   * while the page is laid out (it changes the words that fit), captions
   * afterwards (sizePages()).
   */
  textSize?: number
  captionSize?: number
  /**
   * The journal text is too long for this page at its size (060): at the
   * design size it fits, at this size it runs onto the next page. `fitsAt`
   * is the largest size (percent) that fits. Gone once "Continue on the
   * next page" is chosen (the record's `cont`).
   */
  sizeLong?: { fitsAt: number; at: number }
}

/**
 * How many words of a page's blocks (in order) fit on it. The DOM version in
 * fit.ts measures the real page; without one, estimates are used.
 */
export type FitFn = ((page: BookPage) => number) & {
  /**
   * The px the page's text leaves empty below everything it prints (the
   * page number's free space), measured on the real page; photo sizes
   * (049) may grow the photo area into it.
   */
  room?: (page: BookPage) => number
}

export type FlagKind = 'no-photo' | 'empty-page' | 'long-text' | 'low-dpi' | 'crop-loss' | 'duplicate-photo' | 'text-changed' | 'journal-changed' | 'layouts-paused' | 'break-lost' | 'caption-cut' | 'sizes-unused' | 'empty-slot' | 'leftout-lost' | 'combine-overflow' | 'combine-apart' | 'small-photo' | 'size-long'

export interface ItemFlag {
  kind: FlagKind
  severity: 'hard' | 'soft'
  label: string
}

export interface Pagination {
  pages: BookPage[]
  pagesByItem: Map<string, number[]>
  flagsByItem: Map<string, ItemFlag[]>
  /** Per-page layouts picked by hand (043): page count, picks in force and paused picks, by item. */
  layoutsByItem: Map<string, PageLayoutState>
  /**
   * Entries that open a trip already opened earlier in the book (its opener
   * prints again), by item id, with the trip's title: a reordered page split
   * the trip.
   */
  tripRepeats: Map<string, string>
  includedCount: number
  /** True when text was flowed with real measurements, not estimates. */
  measured: boolean
  /**
   * Pages left out of the printed book (050), in book order: laid out where
   * they would print, never in `pages`, numbered, printed or counted. The
   * Preview's Left out area shows them.
   */
  leftOut: BookPage[]
  /** Every page of each item in order, printed and left out (left-out pages carry `leftOut`). */
  allByItem: Map<string, BookPage[]>
  /** Words on an item's left-out pages, for items that have any. */
  leftOutWords: Map<string, number>
  /** An item's photos that print on none of its pages (only on left-out ones), for items that have any. */
  leftOutPhotos: Map<string, Set<string>>
  /** Combined days (051, src/book/combine.ts), by the group's lead: the days that print together, pages, overflow. */
  combined: Map<string, CombinedGroup>
  /**
   * The layouts chosen automatically with the page before in mind (chooseLayout), by page signature (the item,
   * its part and the page's photos and words). A version of the book (Stage 4, src/book/versions.ts) gives a
   * page with the same signature the same layout, so removing a page never changes the pages after it.
   */
  autoLayouts: Map<string, LayoutId>
  /** "Title and dedication on one page" (061, frontMatter.ts); missing: the book has no dedication. */
  frontMatter?: FrontMatterState
}

/**
 * Hints for laying out a version of the book (Stage 4, src/book/versions.ts) from the master's pages. With
 * them, a page whose photos and words are the master's keeps the master's automatic layout, a page placed by
 * hand keeps its layout while it can (photos that drop out share the space), and the master's later-page picks
 * follow their photos to the page that holds them now, so a version never shows "Page layouts paused".
 */
export interface VersionHints {
  keep: Map<string, LayoutId>
  /** The master's later-page picks in force (043), by item: each with the photos of the page it is on. */
  picks: Map<string, VersionPick[]>
}
export interface VersionPick {
  seg: number
  layout: string
  photos: string[]
}

/** The page count the printer's page rule (054) asks for: at least `count` and `min`, a multiple of `multiple` (2 when unset). */
export function pageTarget(count: number, multiple: number | null | undefined, min: number | null | undefined): number {
  const m = Number.isFinite(multiple) && (multiple as number) >= 1 ? Math.min(24, Math.floor(multiple as number)) : 2
  const base = Math.max(count, Number.isFinite(min) && (min as number) > 0 ? Math.floor(min as number) : 0)
  return Math.ceil(base / m) * m
}

const LONG_TEXT_WORDS = 180
/** Room the second author's rule and spacing take, for estimates. */
const SECOND_AUTHOR_WORDS = 15
const QUIET_MAX_WORDS = LAYOUTS['two-quiet'].textWords
/**
 * Combined days (051), for estimates before the book fonts load: the words a
 * page holds in all with one day, by look, and the room each day after the
 * first takes (its heading and the rule), in words. Measured with the book
 * fonts and the real fitter on 2026-11-29 (see combinedEstimate()).
 */
const COMBINED_EST: Record<string, { words: number; day: number }> = {
  // Two or three days, no photos (measured, Safe margins: 1 day 323, 2 days 266; 3 days 282 on the A3 sizes).
  a2: { words: 323, day: 57 },
  a3: { words: 380, day: 55 },
  // Four days in two columns: the rows share the room, so a day costs little (2 days 410, 4 days 372).
  a4: { words: 400, day: 10 },
  // With the band: two days 191 and 146, three days 240, 186 and 138.
  a2p: { words: 191, day: 45 },
  a3p: { words: 240, day: 51 },
  // Four days, one band row (up to 3 photos): 282 for 2 days, 244 for 4; two band rows: 170 and 124.
  a4p: { words: 260, day: 5 },
  a4pp: { words: 180, day: 18 },
  // Style B: 232, 196 and 150 for 1, 2 and 3 days.
  b: { words: 236, day: 42 },
  // A page the text runs onto: 323, 264 and 177.
  cont: { words: 330, day: 72 },
}

/** The estimate's key for a combined page: its look, its day count, and whether it has a band (and two band rows). */
function combinedEstimate(page: BookPage): { words: number; day: number } {
  const look = page.combo ?? { style: 'a', days: page.quiet?.length ?? 2 }
  // Photo-only pages (photoDays.ts) hold no words.
  if (look.style === 'p') return { words: 0, day: 0 }
  if (look.style === 'cont') return COMBINED_EST.cont
  if (look.style === 'b') return COMBINED_EST.b
  const d = Math.min(4, Math.max(2, look.days))
  const n = page.photos.length
  return COMBINED_EST[`a${d}${n === 0 ? '' : d === 4 && n === 4 ? 'pp' : 'p'}`]
}
/** Combined days (051): a day is not started at the foot of a page with room for fewer words than this. */
const COMBINED_MIN_START_WORDS = 12
/** An overflow this short is pulled back onto its page with smaller type. */
const SHRINK_MAX_WORDS = 40
/** Body sizes to try, largest first, down to the floor. */
const SHRINK_SCALES = [14.5, 14, TYPE.bodyMinSize].map((size) => size / TYPE.bodySize)

function blockWords(blocks: PageBlock[]) {
  return blocks.reduce((n, b) => n + b.tokens.length, 0)
}

export function pageFitBlocks(page: BookPage): PageBlock[] {
  return page.quiet ? page.quiet.flatMap((q) => q.blocks) : page.blocks
}

function estimateFit(page: BookPage): number {
  const total = blockWords(pageFitBlocks(page))
  // A journal text size (060) holds fewer words in the same room, as a smaller shrink holds more.
  const scale = (page.textScale ?? 1) * (page.textSize ?? 1)
  // Combined days (051): the page's words in all, less a few lines for each day's heading after the first.
  if (page.layout === 'combined-days') {
    const est = combinedEstimate(page)
    const cap = Math.floor(est.words / (scale * scale)) - est.day * ((page.quiet?.length ?? 1) - 1)
    return Math.max(0, Math.min(total, cap))
  }
  if (page.quiet) return page.quiet.every((q) => blockWords(q.blocks) <= QUIET_MAX_WORDS) ? total : 0
  const cap = Math.floor(LAYOUTS[page.layout].textWords / (scale * scale)) - (page.blocks.length > 1 ? SECOND_AUTHOR_WORDS : 0)
  return Math.max(0, Math.min(total, cap))
}

/** The folio label: the trip, else the custom chapter in force, else the month (or nothing for an undated page). */
function chapterLabel(v: ItemView, customChapter: string | null): string {
  if (v.trip) return v.trip.title
  if (customChapter) return customChapter
  return v.entry.entry_date ? format(parse(v.entry.entry_date, 'yyyy-MM-dd', new Date()), 'MMMM yyyy') : ''
}

/** The date a page prints: none for a custom page with "Show date on page" off. */
function printedDate(v: ItemView): string | undefined {
  if (v.custom && v.item.custom_show_date === false) return undefined
  return v.entry.entry_date || undefined
}

function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const m = /^(.+?[.!?])(\s|$)/.exec(flat)
  const s = m ? m[1] : flat
  return s.length > 140 ? s.slice(0, 137).trimEnd() + '...' : s
}

/** What every page of an item shares. */
type PageBase = Pick<BookPage, 'itemIds' | 'entryDate' | 'chapter' | 'heading' | 'dateLine'>

/**
 * An item's photos by page when they are placed by hand: page 0 first (it
 * may be empty), then each later page in order. `full` marks a page made
 * with "Make full page" (one photo, printed full).
 */
/**
 * Photos placed by hand, by page, for one segment: its own pages first (page
 * 0 always listed), then those of lost segments after it, in order.
 */
function photoGroupsOf(list: { slot: BookPhotoSlot; photo: BookPhoto }[], seg: number): { photos: BookPhoto[]; full: boolean }[] {
  const key = (s: number, k: number) => `${s}:${k}`
  const by = new Map<string, { s: number; k: number; photos: BookPhoto[]; full: boolean }>([[key(seg, 0), { s: seg, k: 0, photos: [], full: false }]])
  for (const { slot, photo } of list) {
    const s = segOf(slot)
    const k = pageOf(slot)
    const g = by.get(key(s, k)) ?? { s, k, photos: [], full: false }
    g.photos.push(photo)
    g.full = g.photos.length === 1 && !!slot.full
    by.set(key(s, k), g)
  }
  return [...by.values()].sort((a, b) => a.s - b.s || a.k - b.k).map(({ photos, full }) => ({ photos, full }))
}

function slotFor(v: ItemView, photo: BookPhoto, bookTimes: boolean): PagePhoto {
  const slot = v.photos.find((p) => p.photo.id === photo.id)?.slot
  const caption = photoCaption(slot, photo, bookTimes)
  return {
    photo,
    focalX: slot?.focal_x ?? DEFAULT_FOCAL,
    focalY: slot?.focal_y ?? DEFAULT_FOCAL,
    zoom: clampZoom(slot?.zoom),
    ...(caption ? { caption } : {}),
    ...(slot?.bleed ? { bleed: true } : {}),
    // Faces (052): only for a photo nobody has given a focal point.
    ...(photo.face && slot?.focal_x == null && slot?.focal_y == null ? { face: photo.face } : {}),
  }
}

interface Cursor {
  blocks: PageBlock[]
  bi: number
  wi: number
}

function remainingBlocks(c: Cursor): PageBlock[] {
  return c.blocks
    .slice(c.bi)
    .map((b, k) => ({ sectionId: b.sectionId, author: b.author, tokens: k === 0 ? b.tokens.slice(c.wi) : b.tokens }))
    .filter((b) => b.tokens.length > 0)
}

function remainingCount(c: Cursor): number {
  return c.blocks.slice(c.bi).reduce((n, b, k) => n + b.tokens.length - (k === 0 ? c.wi : 0), 0)
}

/** Takes n words from the cursor as page blocks and advances it. */
function take(c: Cursor, n: number): PageBlock[] {
  const out: PageBlock[] = []
  let left = n
  while (left > 0 && c.bi < c.blocks.length) {
    const b = c.blocks[c.bi]
    const t = Math.min(b.tokens.length - c.wi, left)
    if (t > 0) out.push({ sectionId: b.sectionId, author: b.author, tokens: b.tokens.slice(c.wi, c.wi + t) })
    c.wi += t
    left -= t
    if (c.wi >= b.tokens.length) {
      c.bi++
      c.wi = 0
    }
  }
  return out
}

function badgesOf(blocks: PageBlock[], fallback: AuthorKey[]): AuthorKey[] {
  const set = [...new Set(blocks.map((b) => b.author).filter((a): a is AuthorKey => !!a))]
  return set.length ? set : fallback
}

export function paginate(book: Book, views: ItemView[], bookTrip?: BookTrip | null, fit?: FitFn | null, version?: VersionHints | null): Pagination {
  const fitWords: FitFn = fit ?? estimateFit
  // Automatic layouts chosen with the page before in mind, by page signature (a version keeps the master's).
  const autoLayouts = new Map<string, LayoutId>()
  const auto = (sig: string, choose: () => LayoutId): LayoutId => {
    const layout = version?.keep.get(sig) ?? choose()
    autoLayouts.set(sig, layout)
    return layout
  }
  // Edge safety (048) changes where things print, so the fitter measures every page with it.
  const edge = edgeSafety(book.edge_safety)
  // "Show time on all photos" (046); a photo's own show_time overrides it.
  const bookTimes = !!book.show_photo_times
  // "Use the new templates automatically" (052): pages of photos with no words get a photo template.
  const fresh = !!book.auto_templates
  // "Arrange photos to fit" (053): only with the photo templates on.
  const arrangeOn = fresh && !!book.arrange_photos
  // Initial badges only for 'badge_colors'; the other settings print none.
  const withBadges = authorMarks(book.author_marks) === 'badge_colors'
  const badgesFor = (blocks: PageBlock[], fallback: AuthorKey[]) => (withBadges ? badgesOf(blocks, fallback) : [])
  const pages: BookPage[] = []
  const pagesByItem = new Map<string, number[]>()
  const leftOut: BookPage[] = []
  // Every item page in book order, printed and left out (050).
  const seq: BookPage[] = []
  // The book as it would be with nothing left out (050): its page count and last page. Layout choices and
  // side rules for what follows read it, so leaving a page out never changes another page's layout.
  let vcount = 0
  let vlast: Pick<BookPage, 'layout'> | null = null
  // The pages of the segment being placed, printed and left out (placeEntry()).
  let collect: BookPage[] | null = null

  // A page that prints, numbered (the book as it would be is counted by push()).
  const pushReal = (p: Omit<BookPage, 'number' | 'side'>) => {
    const number = pages.length + 1
    const page: BookPage = { ...p, number, side: number % 2 === 1 ? 'right' : 'left', edge }
    pages.push(page)
    for (const id of p.itemIds) {
      const list = pagesByItem.get(id) ?? []
      list.push(number)
      pagesByItem.set(id, list)
    }
    return page
  }
  const push = (p: Omit<BookPage, 'number' | 'side'>) => {
    const page = pushReal(p)
    vcount++
    vlast = page
    if (page.itemIds.length) seq.push(page)
    collect?.push(page)
    return page
  }
  // A page left out (050): laid out where it would print, on the side it would have, never numbered.
  const pushOut = (p: Omit<BookPage, 'number' | 'side'>) => {
    const page: BookPage = { ...p, number: 0, side: vcount % 2 === 0 ? 'right' : 'left', edge, leftOut: true }
    leftOut.push(page)
    vcount++
    vlast = page
    seq.push(page)
    collect?.push(page)
    return page
  }
  const nextSide = () => ((pages.length + 1) % 2 === 1 ? 'right' : 'left')
  const blank = (): Omit<BookPage, 'number' | 'side'> => ({
    kind: 'blank', layout: 'blank', itemIds: [], photoIds: [], photos: [], blocks: [], badges: [], facts: [], chapter: '', auto: true,
  })
  // A blank where the side needs one: in the printed pages, and in the book as it would be (they differ only when pages are left out).
  const ensureSide = (side: 'left' | 'right') => {
    const vside = vcount % 2 === 0 ? 'right' : 'left'
    if (nextSide() !== side) {
      const b = pushReal(blank())
      if (vside !== side) {
        vcount++
        vlast = b
      }
    } else if (vside !== side) {
      vcount++
      vlast = { layout: 'blank' }
    }
  }
  // A page about to be pushed, with the number and side it will get.
  const draft = (p: Omit<BookPage, 'number' | 'side'>): BookPage => ({
    ...p,
    number: pages.length + 1,
    side: nextSide(),
    edge,
  })

  const lastLayout = () => vlast?.layout ?? null

  // Fills a body page from the cursor (its blocks already hold the rest of
  // the text). A short leftover is pulled onto the page at a slightly
  // smaller size; a longer one continues on the next page.
  // `cap` stops the page at the end of a left-out range (050), as if the text ended there.
  const fillBody = (page: BookPage, cursor: Cursor, atLeastOne: boolean, cap = Infinity, size?: SizeAt) => {
    if (size && size.factor !== 1) page.textSize = size.factor
    const total = Math.min(remainingCount(cursor), cap)
    const n = Math.min(fitWords(page), total)
    // All of the text fits at a factor (a short leftover at a slightly smaller size, as below).
    const fitsAt = (f: number): boolean => {
      const at = { ...page, textSize: f === 1 ? undefined : f }
      const k = fitWords(at)
      return k >= total || (total - k <= SHRINK_MAX_WORDS && SHRINK_SCALES.some((scale) => fitWords({ ...at, textScale: scale }) >= total))
    }
    // Text sizes (060): larger text that no longer fits this page is flagged (it continues on the next page, never cut),
    // with the largest size that fits; unless "Continue on the next page" was chosen.
    if (n < total && (page.textSize ?? 1) > 1 && !size?.rec?.cont) {
      const now = Math.round((page.textSize ?? 1) * 100)
      for (let pct = now - SIZE_STEP; pct >= 100; pct -= SIZE_STEP) {
        if (fitsAt(pct / 100)) {
          page.sizeLong = { fitsAt: pct, at: now }
          break
        }
      }
    }
    if (n < total && total - n <= SHRINK_MAX_WORDS) {
      for (const scale of SHRINK_SCALES) {
        if (fitWords({ ...page, textScale: scale }) >= total) {
          page.textScale = scale
          delete page.sizeLong
          page.blocks = take(cursor, total)
          return
        }
      }
    }
    page.blocks = take(cursor, atLeastOne ? Math.max(1, n) : n)
  }
  // The journal text size of the page about to be drafted in this part (060): by its place among the part's pages so far.
  const sizeHere = (v: ItemView, seg: number): SizeAt => textFactorAt(book, v.item, seg, collect?.length ?? 0)

  // The title of the last custom chapter divider, used as the folio label after it.
  let customChapter: string | null = null

  // A photo template for these photos (2 or more; the first 6 print): the one that crops them least where they print
  // (templateChoice.ts). With "Arrange photos to fit" (053) the photos may change slots, unless "Keep my order" is on
  // for one of them; `order` is then where each goes, and `arrange` what the page says in the panel.
  const templateFor = (v: ItemView, photos: BookPhoto[]): { layout: LayoutId; order: number[] | null; arrange?: 'arranged' | 'kept' } => {
    const k = Math.min(photos.length, MAX_PAGE_PHOTOS)
    const placed = photos.slice(0, k).map((p) => slotFor(v, p, bookTimes))
    const side = nextSide()
    const templates = templatesFor(k, placed.filter((p) => isPortrait(p.photo)).length)
    if (!arrangeOn) return { layout: bestTemplate(templates, (layout) => slotScores(book, layout, placed, side, edge)), order: null }
    const kept = photos.slice(0, k).some((p) => v.photos.find((q) => q.photo.id === p.id)?.slot.keep_order)
    if (kept) return { layout: bestTemplate(templates, (layout) => slotScores(book, layout, placed, side, edge)), order: null, arrange: 'kept' }
    const got = bestArrangement(templates, k, (layout, photo, slot) => slotScoreAt(book, layout, placed[photo], slot, k, side, edge))
    return got.order ? { ...got, arrange: 'arranged' } : got
  }
  /** `photos` in the arranged order (its first `order.length`), else as they are. */
  const inOrder = <T,>(photos: T[], order: number[] | null): T[] => (order ? [...order.map((i) => photos[i]), ...photos.slice(order.length)] : photos)

  // Photo pages of up to `max` photos (layouts chosen as for any page); `full` forces one full photo.
  const photoPages = (photos: BookPhoto[], v: ItemView, base: PageBase, badges: AuthorKey[], grids: boolean, full: boolean) => {
    // A photo page whose photos are all marked `out` is left out (050).
    const out = new Set(v.photos.filter((p) => p.slot.out).map((p) => p.photo.id))
    let rest = photos
    while (rest.length > 0) {
      // Up to 6 photos a page when placed by hand or with the photo templates on (052), else 4 as before.
      const chunk = rest.slice(0, grids || fresh ? MAX_PAGE_PHOTOS : 4)
      const shaped = !(full && rest.length === 1) && fresh && chunk.length >= 2
      const pick = shaped ? templateFor(v, chunk) : null
      const next: LayoutId =
        full && rest.length === 1
          ? 'full-bleed'
          : pick
            ? pick.layout
            : auto(`${v.item.id}|photos|${chunk.map((p) => p.id).join(',')}`, () =>
                chooseLayout(
                  { photoCount: chunk.length, portraitCount: chunk.filter(isPortrait).length, words: 0, milestone: false, grids, fresh },
                  lastLayout(),
                ),
              )
      const n = LAYOUTS[next].slots.length
      const more = inOrder(rest.slice(0, n), pick?.order ?? null)
      ;(more.length > 0 && more.every((p) => out.has(p.id)) ? pushOut : push)({
        ...base,
        kind: 'continued',
        layout: next,
        ...(shaped ? { autoTemplate: true } : {}),
        ...(pick?.arrange ? { arrange: pick.arrange } : {}),
        photoIds: more.map((p) => p.id),
        photos: more.map((p) => slotFor(v, p, bookTimes)),
        blocks: [],
        badges,
        facts: [],
      })
      rest = rest.slice(n)
    }
  }

  const layoutsByItem = new Map<string, PageLayoutState>()

  // One segment of an item (044): its text, its photos, its first-page layout and caption. Returns the badges of its last part.
  const placeSegment = (v: ItemView, S: ItemSegment, base: PageBase, first: boolean): AuthorKey[] => {
    const withText = S.sections.filter((s) => s.words > 0)
    // This segment's photos, plus those of a lost segment after it (they follow its own).
    const list = v.photos.filter((p) => printedSeg(segOf(p.slot), v.breaks) === S.seg)
    // A later part with nothing in it (its text all hidden, no photos) prints no page.
    if (!first && S.words === 0 && list.length === 0) return badgesFor([], v.authors)
    // Photos placed by hand (src/book/photoPages.ts): page 0 here, the rest on their own pages after the text.
    const byHand = list.some((p) => p.slot.page != null)
    const groups = byHand ? photoGroupsOf(list, S.seg) : []
    if (byHand && groups[0].photos.length === 0 && S.words === 0 && groups.length > 1) groups.shift()
    const firstGroup = byHand ? groups[0] : null
    const laterGroups = byHand ? groups.slice(1) : []
    const allPhotos = firstGroup ? firstGroup.photos : list.map((p) => p.photo)
    const parts =
      v.item.split_authors && withText.length > 1
        ? withText.map((s, k) => ({ sections: [s], photos: k === 0 ? allPhotos : [] }))
        : [{ sections: withText, photos: allPhotos }]
    const entryBadges = v.authors
    let lastBadges: AuthorKey[] = badgesFor([], entryBadges)
    // Segment 0's first page uses layout_override; a later segment's, its page_layouts entry for page 0 (043).
    const firstPick = first ? v.item.layout_override : (v.item.page_layouts ?? []).find((pl) => pl.seg === S.seg && pl.page === 0)?.layout ?? null
    const caption = segCaption(v.item, S.seg)

    // Pages left out (050): a text page whose words start in a left-out range, or a photo page whose photos are all
    // marked `out`. Each end of a range starts a new text page, so the pages around a left-out one keep their words.
    const secIdx = new Map(v.sections.map((x, i) => [x.section.id, i]))
    const stops = stopsOf(v.leftOut)
    const outPhotos = new Set(v.photos.filter((p) => p.slot.out).map((p) => p.photo.id))
    const posOf = (c: Cursor): TextPos | null => {
      const b = c.blocks[c.bi]
      const t = b?.tokens[c.wi]
      return b && t ? { sec: secIdx.get(b.sectionId) ?? 0, offset: t.at ?? 0 } : null
    }
    const capOf = (c: Cursor): number => {
      const cur = stops.length ? posOf(c) : null
      const stop = cur ? stops.find((x) => cmpPos(x, cur) > 0) : undefined
      if (!stop) return Infinity
      let n = 0
      for (let bi = c.bi; bi < c.blocks.length; bi++) {
        const b = c.blocks[bi]
        const sec = secIdx.get(b.sectionId) ?? 0
        for (let wi = bi === c.bi ? c.wi : 0; wi < b.tokens.length; wi++) {
          if (cmpPos({ sec, offset: b.tokens[wi].at ?? 0 }, stop) >= 0) return n
          n++
        }
      }
      return n
    }
    const place = (page: BookPage, start: TextPos | null) => {
      const out = page.blocks.length > 0 ? inLeftOut(v.leftOut, start) : page.photos.length > 0 && page.photoIds.every((id) => outPhotos.has(id))
      return (out ? pushOut : push)(page)
    }

    parts.forEach((part, k) => {
      const cursor: Cursor = {
        blocks: part.sections.map((s) => ({ sectionId: s.section.id, author: s.author, tokens: s.tokens })),
        bi: 0,
        wi: 0,
      }
      const words = remainingCount(cursor)
      // A version (Stage 4): a layout picked by hand is kept unless the page has no photo left for its photo slots.
      const lostAll = !!version && part.photos.length === 0 && isEntryLayout(firstPick) && LAYOUTS[firstPick as LayoutId].slots.length > 0
      const override = k === 0 && isEntryLayout(firstPick) && !lostAll ? (firstPick as LayoutId) : null
      const fullFirst = k === 0 && !!firstGroup?.full && part.photos.length === 1 && words === 0
      // With the photo templates on (052): a page of 2 or more photos and no words gets the template that crops them least.
      const shaped = !override && !fullFirst && fresh && words === 0 && part.photos.length >= 2 && !(first && k === 0 && v.milestone)
      const pick = shaped ? templateFor(v, part.photos) : null
      const layout: LayoutId =
        override ??
        (fullFirst
          ? 'full-bleed'
          : pick
            ? pick.layout
            : auto(`${v.item.id}|${S.seg}|${k}|${first ? 1 : 0}|${words}|${part.photos.map((p) => p.id).join(',')}`, () =>
                chooseLayout(
                  {
                    photoCount: part.photos.length,
                    portraitCount: part.photos.filter(isPortrait).length,
                    words,
                    milestone: first && k === 0 && !!v.milestone,
                    grids: byHand,
                    fresh,
                  },
                  lastLayout(),
                ),
              ))
      const def = LAYOUTS[layout]
      const placed = inOrder(part.photos.slice(0, def.slots.length), pick?.order ?? null)
      const rest = part.photos.slice(def.slots.length)
      const partBadges = badgesFor(remainingBlocks(cursor), entryBadges)
      lastBadges = partBadges

      // First page of this part.
      const firstPage = draft({
        ...base,
        kind: 'entry',
        layout,
        photoIds: placed.map((p) => p.id),
        photos: placed.map((p) => slotFor(v, p, bookTimes)),
        blocks: def.text === 'body' ? remainingBlocks(cursor) : [],
        badges: partBadges,
        facts: first && k === 0 && def.facts ? v.facts : [],
        caption: def.text === 'caption' || layout === 'navy-frame' ? caption : null,
        quote: def.text === 'quote' ? caption || firstSentence(tokensText(remainingBlocks(cursor)[0]?.tokens ?? [])) : null,
        dropCap: layout === 'text-day' && k === 0 && first,
        milestone: first && k === 0 && v.milestone ? { title: v.milestone.title } : null,
        ...(shaped ? { autoTemplate: true } : {}),
        ...(pick?.arrange ? { arrange: pick.arrange } : {}),
        ...(version && override ? { locked: true } : {}),
      })
      const firstStart = posOf(cursor)
      const firstSize = sizeHere(v, S.seg)
      if (def.text === 'body' && firstPage.blocks.length) fillBody(firstPage, cursor, false, capOf(cursor), firstSize)
      place(firstPage, firstStart)

      // Text that does not fit continues on text pages.
      let guard = 0
      while (remainingCount(cursor) > 0 && guard++ < 200) {
        const page = draft({
          ...base,
          kind: 'continued',
          layout: 'text-day',
          photoIds: [],
          photos: [],
          blocks: remainingBlocks(cursor),
          badges: partBadges,
          facts: [],
          dropCap: false,
        })
        const start = posOf(cursor)
        fillBody(page, cursor, true, capOf(cursor), sizeHere(v, S.seg))
        place(page, start)
      }

      // Photos that do not fit continue on photo pages.
      photoPages(rest, v, base, partBadges, byHand, false)
    })

    // Photo pages placed by hand, after the text, in order.
    for (const g of laterGroups) photoPages(g.photos, v, base, lastBadges, true, g.full)
    return lastBadges
  }

  // `fromSeg`: the part to start at (a combined day's later parts follow its combined page, 051).
  const placeEntry = (v: ItemView, fromSeg = 0) => {
    const base: PageBase = {
      itemIds: [v.item.id],
      // A custom page can keep its date for ordering but not print it (039).
      entryDate: printedDate(v),
      chapter: chapterLabel(v, customChapter),
      heading: v.custom ? v.item.custom_title?.trim() || null : v.heading.title,
      dateLine: v.custom ? null : v.heading.dateLine,
    }
    // Each segment in force (044) gets its own pages; layouts picked by hand (043) apply per segment and pause when its page count changed.
    const state: PageLayoutState = { count: 0, counts: {}, applied: [], paused: [] }
    v.segments.forEach((S, si) => {
      if (si < fromSeg) return
      // The segment's pages, printed and left out (050): picks and page positions count them all.
      const segPages: BookPage[] = []
      collect = segPages
      placeSegment(v, S, base, si === 0)
      collect = null
      segPages.forEach((p, k) => {
        p.seg = S.seg
        p.segPage = k
      })
      state.counts[S.seg] = segPages.length
      // A layout picked by hand for a later page is not automatic: the stored order, and the crop flag at its usual share.
      const order = v.photos.map((x) => x.photo.id)
      const byHand = (p: BookPage) => {
        Object.assign(p, storedPage(p, order))
        delete p.arrange
        delete p.autoTemplate
        if (version) p.locked = true
      }
      // A version (Stage 4): the master's picks in force, each on the page that holds its photos now.
      const list = version ? followPicks(version.picks.get(v.item.id) ?? [], v.item.page_layouts, segPages, S.seg) : v.item.page_layouts
      const r = applyPageLayouts(list, segPages, S.seg, byHand)
      state.applied.push(...r.applied)
      state.paused.push(...r.paused)
    })
    const inForce = new Set(v.segments.map((S) => S.seg))
    if (!version) for (const pl of v.item.page_layouts ?? []) if (!inForce.has(pl.seg)) state.paused.push(pl)
    state.count = state.counts[0] ?? 0
    layoutsByItem.set(v.item.id, state)
  }

  const included = views.filter((v) => v.item.included)

  // Combined days (051): a group's lead and the listed days that follow it print stacked on one page.
  const combined = new Map<string, CombinedGroup>()
  const tripOf = tripsInForce(included)
  const sameTrip = (a: ItemView, b: ItemView) => !!book.trip_id || tripOf.get(a.item.id) === tripOf.get(b.item.id)
  // One day on a combined page: its heading, and its text before its first page break (044) less left-out text (050).
  const dayCursor = (v: ItemView): Cursor => {
    const secIdx = new Map(v.sections.map((x, k) => [x.section.id, k]))
    const blocks = (v.segments[0]?.sections ?? v.sections)
      .filter((s) => s.words > 0)
      .map((s) => ({
        sectionId: s.section.id,
        author: s.author,
        tokens: v.leftOut.applied.length ? s.tokens.filter((t) => !inLeftOut(v.leftOut, { sec: secIdx.get(s.section.id) ?? 0, offset: t.at ?? 0 })) : s.tokens,
      }))
      .filter((b) => b.tokens.length > 0)
    return { blocks, bi: 0, wi: 0 }
  }
  const halfOf = (v: ItemView, blocks: PageBlock[], continued: boolean, bare = false): QuietHalf => ({
    itemId: v.item.id,
    entryDate: printedDate(v) ?? '',
    heading: v.custom ? v.item.custom_title?.trim() || null : v.heading.title,
    dateLine: v.custom ? null : v.heading.dateLine,
    badges: badgesFor(blocks, v.authors),
    blocks,
    ...(continued ? { continued: true } : {}),
    ...(bare ? { bare: true } : {}),
  })
  // A day's photos that can go on its combined page: its printed photos before any page break (044), none on a left-out photo page (050).
  type Pooled = { v: ItemView; photo: BookPhoto }
  const poolOf = (unit: ItemView[]): Pooled[] =>
    unit.flatMap((m) => m.photos.filter((p) => !p.slot.out && printedSeg(segOf(p.slot), m.breaks) === 0).map((p) => ({ v: m, photo: p.photo })))
  const pickOf = (q: Pooled): CombinedPhoto => ({ item: q.v.item.id, photo: q.photo.id })
  // The photos on the combined page, per day, in the days' order: those picked by hand that are still there, else
  // automatic (style A: each day's first photo, then another of each day's, until the band holds one photo a day; style
  // B: each day's first photo). After its first photo a day gives the one whose shape suits the band's slots best (the
  // least cropped; ties in the day's order), so a wide band does not take a portrait while a landscape is free.
  const pagePhotosFor = (pools: Pooled[][], c: BookCombine, look: 'a' | 'b', cap: number): { per: Pooled[][]; auto: boolean } => {
    const manual = c.photos
    if (manual) {
      if (manual.length === 0) return { per: pools.map(() => []), auto: false }
      const has = (q: Pooled) => manual.some((m) => m.item === q.v.item.id && m.photo === q.photo.id)
      const picked = pools.map((pool) => pool.filter(has))
      if (picked.some((l) => l.length > 0)) {
        let left = cap
        const per = picked.map((l) => {
          const kept = l.slice(0, look === 'b' ? 1 : Math.max(0, left))
          left -= kept.length
          return kept
        })
        return { per, auto: false }
      }
    }
    if (look === 'b') return { per: pools.map((pool) => pool.slice(0, 1)), auto: true }
    const target = Math.min(cap, pools.length)
    const slots = combinedRectsPx({ style: 'a', days: pools.length }, target, 'left')
    const slotRatio = slots.length ? slots.reduce((n, r) => n + r.w / r.h, 0) / slots.length : 1
    const misfit = (q: Pooled) => {
      const px = photoPixels(q.photo)
      return px && px.w > 0 && px.h > 0 ? Math.abs(Math.log(px.w / px.h / slotRatio)) : 0
    }
    const per: Pooled[][] = pools.map(() => [])
    const left = pools.map((pool) => [...pool])
    let count = 0
    for (let r = 0; count < target && left.some((l) => l.length > 0); r++) {
      left.forEach((l, k) => {
        if (count >= target || l.length === 0) return
        let at = 0
        if (r > 0) l.forEach((q, i) => (misfit(q) < misfit(l[at]) - 1e-9 ? (at = i) : null))
        per[k].push(l[at])
        l.splice(at, 1)
        count++
      })
    }
    // A day's photos print in the day's order.
    per.forEach((list, k) => list.sort((a, b) => pools[k].indexOf(a) - pools[k].indexOf(b)))
    return { per, auto: true }
  }
  // The pages a run of days prints on, not yet pushed: everything on one page when it fits (a short leftover at a
  // smaller size, as on any page), else whole days while they fit and as much of the next as fits, the rest on more pages
  // (no photos, "continued" by a day that runs on). The photos are on the first page only.
  const layoutCombined = (units: ItemView[][], c: BookCombine) => {
    const look = lookOf(c.layout, units.length)
    const cap = bandCap(units.length, look)
    const pools = units.map(poolOf)
    const { per, auto } = pagePhotosFor(pools, c, look, cap)
    const chipFor = (key: ItemView): string | undefined => {
      const d = printedDate(key)
      return d ? format(parse(d, 'yyyy-MM-dd', new Date()), 'MMM d') : undefined
    }
    // A photo on the combined page prints with its day's chip and no caption.
    const onPage = (q: Pooled, key: ItemView): PagePhoto => {
      const { caption: _caption, ...rest } = slotFor(q.v, q.photo, bookTimes)
      void _caption
      const chip = chipFor(key)
      return { ...rest, ...(chip ? { chip } : {}) }
    }
    const perPhotos = per.map((list, k) => list.map((q) => onPage(q, units[k][0])))
    const keyIds = units.map((u) => u[0].item.id)
    const members = units.flat().map((v) => v.item.id)
    const owner = new Map(per.flat().map((q) => [q.photo.id, q.v.item.id]))
    const days = units.map((u) => ({ v: u[0], cursor: dayCursor(u[0]), started: false, bare: u[0].custom && isPhotoPage(u[0].item) }))
    const chapter = chapterLabel(units[0][0], customChapter)
    // Text sizes (060): the whole group takes its lead's first-page size.
    const comboSize = textFactorAt(book, units[0][0].item, 0, 0).factor
    const make = (halves: QuietHalf[], first: boolean, scale?: number): BookPage => {
      const photos: PagePhoto[] = []
      let quiet = halves
      let combo: CombinedLook
      if (!first) combo = { style: 'cont', days: units.length }
      else if (look === 'a') {
        photos.push(...perPhotos.flat())
        combo = { style: 'a', days: units.length }
      } else {
        const rows: number[] = []
        quiet = halves.map((h, row) => {
          const p = perPhotos[keyIds.indexOf(h.itemId)]?.[0]
          if (!p) return h
          rows.push(row)
          photos.push(p)
          return { ...h, photo: photos.length - 1 }
        })
        combo = { style: 'b', days: units.length, rows }
      }
      return draft({
        kind: first ? 'entry' : 'continued',
        layout: 'combined-days',
        // The first page: every item whose text or photos are on it (a photo page that joins a day, by its photos).
        itemIds: first ? members.filter((id) => quiet.some((h) => h.itemId === id) || photos.some((p) => owner.get(p.photo.id) === id)) : quiet.map((h) => h.itemId),
        photoIds: photos.map((p) => p.photo.id),
        photos,
        blocks: [],
        badges: [],
        facts: [],
        chapter,
        quiet,
        combo,
        ...(scale ? { textScale: scale } : {}),
        ...(comboSize !== 1 ? { textSize: comboSize } : {}),
      })
    }
    const out: BookPage[] = []
    let k = 0
    let guard = 0
    while (k < days.length && guard++ < 200) {
      const first = out.length === 0
      // A photo page that is a day of its own has only its photos, which are on the first page.
      while (!first && k < days.length && days[k].bare) k++
      if (k >= days.length) break
      const all = days.slice(k).filter((d) => first || !d.bare).map((d) => halfOf(d.v, remainingBlocks(d.cursor), d.started, d.bare))
      const total = blockWords(all.flatMap((h) => h.blocks))
      const whole = make(all, first)
      const n = fitWords(whole)
      if (n >= total) {
        out.push(whole)
        break
      }
      if (total - n <= SHRINK_MAX_WORDS) {
        const scale = SHRINK_SCALES.find((s) => fitWords(make(all, first, s)) >= total)
        if (scale) {
          out.push(make(all, first, scale))
          break
        }
      }
      const halves: QuietHalf[] = []
      let placed = 0
      for (; k < days.length; k++) {
        const d = days[k]
        if (!first && d.bare) continue
        const rest = remainingBlocks(d.cursor)
        const want = blockWords(rest)
        const room = fitWords(make([...halves, halfOf(d.v, rest, d.started, d.bare)], first)) - placed
        if (room >= want) {
          halves.push(halfOf(d.v, take(d.cursor, want), d.started, d.bare))
          d.started = true
          placed += want
          continue
        }
        const w = halves.length === 0 ? Math.max(1, room) : room >= COMBINED_MIN_START_WORDS ? room : 0
        if (w > 0) {
          halves.push(halfOf(d.v, take(d.cursor, w), d.started))
          d.started = true
        }
        break
      }
      out.push(make(halves, first))
    }
    // What the first page holds: its photos, by the day's item each belongs to.
    const firstPage = out[0]
    const shown: CombinedPhoto[] = (firstPage?.photos ?? []).map((p) => ({ item: owner.get(p.photo.id) ?? keyIds[0], photo: p.photo.id }))
    return { pages: out, look, cap, auto, shown, pools: units.map((u, j) => ({ day: u[0].item.id, photos: pools[j].map(pickOf) })) }
  }
  // Combined days with no text (photoDays.ts): every printed photo of the days (before any page break, none on a
  // left-out photo page) prints, each day under its own heading. A page holds 6 photos at most, none under 1.5 in:
  // when they do not all fit, the day with the most gives up its last photo first (the later day on a tie), and
  // what is left continues on pages of the same look, the days in order, "continued" after each weekday. Null when
  // the days cannot share a page even with one photo each.
  const layoutPhotoDays = (units: ItemView[][]) => {
    const pools = units.map(poolOf)
    const keyIds = units.map((u) => u[0].item.id)
    const members = units.flat().map((v) => v.item.id)
    const owner = new Map(pools.flat().map((q) => [q.photo.id, q.v.item.id]))
    // No captions on a combined page, and no chips here: the day's heading is above its photos.
    const placedOf = pools.map((pool) =>
      pool.map((q) => {
        const { caption: _caption, ...rest } = slotFor(q.v, q.photo, bookTimes)
        void _caption
        return rest as PagePhoto
      }),
    )
    const aspects = pools.map((pool) =>
      pool.map((q) => {
        const px = photoPixels(q.photo)
        return px && px.w > 0 && px.h > 0 ? px.w / px.h : 4 / 3
      }),
    )
    // "Arrange photos to fit" (053), unless a photo of the day has "Keep my order".
    const mayMove = pools.map((pool) => arrangeOn && !pool.some((q) => q.v.photos.find((x) => x.photo.id === q.photo.id)?.slot.keep_order))
    const scoreIn = (p: PagePhoto, w: number, h: number): SlotScore => {
      const px = photoPixels(p.photo)
      if (!px) return { lost: 0, facesCut: false }
      const inches = { w: w / 96, h: h / 96 }
      const f = focalOf(p, inches.w, inches.h)
      return {
        lost: cropReading(px, inches, f.focalX, f.focalY, p.zoom).lost,
        facesCut: !!p.face && !facesShow(p.face, visibleRegion(px, inches, f.focalX, f.focalY, p.zoom)),
      }
    }
    const span = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i)
    const planFor = (ds: number[], lists: number[][]): PdPlan | null =>
      planPhotoDays(
        ds.map((d, k) => ({ aspects: lists[k].map((i) => aspects[d][i]), arrange: mayMove[d] })),
        (k, j, w, h) => scoreIn(placedOf[ds[k]][lists[k][j]], w, h),
      )
    const next = pools.map(() => 0)
    const fitPage = (ds: number[], want: number[]): { counts: number[]; plan: PdPlan } | null => {
      const counts = [...want]
      for (let guard = 0; guard < 60; guard++) {
        if (counts.reduce((s, x) => s + x, 0) <= MAX_PAGE_PHOTOS) {
          const plan = planFor(ds, ds.map((d, k) => span(next[d], counts[k])))
          if (plan) return { counts, plan }
        }
        let at = -1
        counts.forEach((c, k) => {
          if (c > 1 && (at < 0 || c >= counts[at])) at = k
        })
        if (at < 0) return null
        counts[at]--
      }
      return null
    }
    const chapter = chapterLabel(units[0][0], customChapter)
    const make = (ds: number[], counts: number[], plan: PdPlan, first: boolean): BookPage => {
      const photos: PagePhoto[] = []
      const quiet = ds.map((d, k) => {
        const list = span(next[d], counts[k])
        for (const j of plan.days[k].order) photos.push(placedOf[d][list[j]])
        return halfOf(units[d][0], [], !first)
      })
      return draft({
        kind: first ? 'entry' : 'continued',
        layout: 'combined-days',
        itemIds: members.filter((id) => ds.some((d) => keyIds[d] === id) || photos.some((p) => owner.get(p.photo.id) === id)),
        photoIds: photos.map((p) => p.photo.id),
        photos,
        blocks: [],
        badges: [],
        facts: [],
        chapter,
        quiet,
        combo: { style: 'p', days: ds.length, plan },
      })
    }
    const all = units.map((_, d) => d)
    const firstFit = fitPage(all, pools.map((pool) => pool.length))
    if (!firstFit) return null
    const out = [make(all, firstFit.counts, firstFit.plan, true)]
    all.forEach((d, k) => (next[d] += firstFit.counts[k]))
    const onFirst = next.reduce((s, x) => s + x, 0)
    const rest = (d: number) => pools[d].length - next[d]
    for (let guard = 0; guard < 100; guard++) {
      const left = all.filter((d) => rest(d) > 0)
      if (left.length === 0) break
      let ds = [left[0]]
      let fit = fitPage(ds, [rest(left[0])])
      if (!fit) break
      // Whole days while they fit with all their photos; the first may be split.
      if (fit.counts[0] === rest(left[0])) {
        for (const d of left.slice(1)) {
          const tryDs = [...ds, d]
          const want = tryDs.map(rest)
          if (tryDs.length > 4 || want.reduce((s, x) => s + x, 0) > MAX_PAGE_PHOTOS) break
          const plan = planFor(tryDs, tryDs.map((x, k) => span(next[x], want[k])))
          if (!plan) break
          ds = tryDs
          fit = { counts: want, plan }
        }
      }
      const got = fit
      out.push(make(ds, got.counts, got.plan, false))
      ds.forEach((d, k) => (next[d] += got.counts[k]))
    }
    const placed = new Set<string>()
    const shown: CombinedPhoto[] = []
    for (const page of out) {
      for (const p of page.photos) {
        const item = owner.get(p.photo.id) ?? keyIds[0]
        placed.add(`${item}|${p.photo.id}`)
        shown.push({ item, photo: p.photo.id })
      }
    }
    return { pages: out, shown, placed, carried: shown.length - onFirst, pools: units.map((u, j) => ({ day: u[0].item.id, photos: pools[j].map(pickOf) })) }
  }
  const baseOf = (v: ItemView): PageBase => ({
    itemIds: [v.item.id],
    entryDate: printedDate(v),
    chapter: chapterLabel(v, customChapter),
    heading: v.custom ? v.item.custom_title?.trim() || null : v.heading.title,
    dateLine: v.custom ? null : v.heading.dateLine,
  })
  // A combined day's left-out text (050) stays out: laid out on left-out pages of its own after the combined page,
  // one run of pages per range, so the Left out area lists them and Add back puts the text back on the combined page.
  const leftOutOfDay = (v: ItemView) => {
    if (v.leftOut.applied.length === 0) return
    const secIdx = new Map(v.sections.map((x, k) => [x.section.id, k]))
    const ranges = new Map<number, PageBlock[]>()
    for (const s of v.segments[0]?.sections ?? v.sections) {
      for (const t of s.tokens) {
        const r = rangeAt(v.leftOut, { sec: secIdx.get(s.section.id) ?? 0, offset: t.at ?? 0 })
        if (!r) continue
        const list = ranges.get(r.index) ?? []
        const last = list[list.length - 1]
        if (last && last.sectionId === s.section.id) last.tokens.push(t)
        else list.push({ sectionId: s.section.id, author: s.author, tokens: [t] })
        ranges.set(r.index, list)
      }
    }
    const base = baseOf(v)
    for (const blocks of ranges.values()) {
      const cursor: Cursor = { blocks, bi: 0, wi: 0 }
      let guard = 0
      while (remainingCount(cursor) > 0 && guard++ < 200) {
        const rest = remainingBlocks(cursor)
        const page = draft({ ...base, kind: 'continued', layout: 'text-day', photoIds: [], photos: [], blocks: rest, badges: badgesFor(rest, v.authors), facts: [], dropCap: false })
        fillBody(page, cursor, true)
        pushOut(page)
      }
    }
  }
  // Places the group led by included[i], when it has one: returns how many items it took (0 or 1: none, place as usual).
  const combineAt = (i: number): number => {
    const lead = included[i]
    const c = lead.item.combine
    const listed = c?.with ?? []
    if (!c || listed.length === 0) return 0
    const run = runFrom(included, i, sameTrip)
    const members = run.flat().map((v) => v.item.id)
    const record = apartGroup(
      lead.item.id,
      listed.filter((id) => !members.includes(id)),
      run.map((u) => u[0].item.id),
    )
    record.members = members
    combined.set(lead.item.id, record)
    if (run.length < 2) return 1
    record.rest = c.rest === 'off' ? 'off' : 'page'
    // Days with no text: one photo page, each day under its own heading (photoDays.ts); every photo prints there or
    // on the pages after it, so none is left for the other photos' pages but the ones on a left-out photo page.
    const photoOnly = run.every((u) => u.every((v) => v.words === 0)) ? layoutPhotoDays(run) : null
    let shownKeys: Set<string>
    if (photoOnly) {
      record.pages = photoOnly.pages.length
      record.look = 'p'
      record.photos = photoOnly.shown
      record.pools = photoOnly.pools
      record.cap = MAX_PAGE_PHOTOS
      record.carried = photoOnly.carried
      for (const p of photoOnly.pages) push(p)
      shownKeys = photoOnly.placed
    } else {
      const laid = layoutCombined(run, c)
      record.pages = laid.pages.length
      record.overflow = laid.pages.length > 1
      record.look = laid.look
      record.photos = laid.shown
      record.pools = laid.pools
      record.cap = laid.cap
      record.auto = laid.auto
      if (record.overflow) {
        for (let k = run.length - 1; k >= 2; k--) {
          if (layoutCombined(run.slice(0, k), c).pages.length === 1) {
            record.fitsFirst = k
            break
          }
        }
      }
      for (const p of laid.pages) push(p)
      shownKeys = new Set(laid.shown.map((p) => `${p.item}|${p.photo}`))
    }
    // The days' other photos (before any page break) follow on photo pages, by the item each belongs to, unless they
    // are left off while the days are combined; a left-out photo page (050) stays left out either way.
    let restCount = 0
    for (const m of run.flat()) {
      const list = m.photos.filter((p) => printedSeg(segOf(p.slot), m.breaks) === 0 && !shownKeys.has(`${m.item.id}|${p.photo.id}`))
      restCount += list.filter((p) => !p.slot.out).length
      const after = record.rest === 'off' ? list.filter((p) => p.slot.out) : list
      if (after.length === 0) continue
      const badges = badgesFor([], m.authors)
      if (after.some((p) => p.slot.page != null)) {
        for (const g of photoGroupsOf(after, 0)) if (g.photos.length) photoPages(g.photos, m, baseOf(m), badges, true, g.full)
      } else photoPages(after.map((p) => p.photo), m, baseOf(m), badges, false, false)
    }
    record.restCount = restCount
    for (const u of run) leftOutOfDay(u[0])
    // The last day's text after its first page break follows on its own pages.
    const last = run[run.length - 1][0]
    if (last.segments.length > 1) placeEntry(last, 1)
    // The days' own layouts are kept, unused while they are combined: none is paused.
    for (const v of run.flat()) {
      if (layoutsByItem.has(v.item.id)) continue
      const count = pagesByItem.get(v.item.id)?.length ?? 0
      layoutsByItem.set(v.item.id, { count, counts: { 0: count }, applied: [], paused: [] })
    }
    return members.length
  }

  // "Title and dedication on one page" (061): one page when the dedication fits under the title, else the pages as before.
  let front: Omit<FrontMatterState, 'saves'> | undefined
  if (book.dedication?.trim()) {
    const fm = frontMatterOf(book)
    const words = {
      title: cleanText(book.cover_title) || cleanText(book.title),
      subtitle: cleanText(book.subtitle),
      dateLine: book.cover_date_line == null ? bookDateLine(book.date_from, book.date_to) : cleanText(book.cover_date_line),
      byline: cleanText(book.byline),
      dedication: cleanText(book.dedication),
    }
    const percent = dedicationPercent(book)
    const fits = sharedFit(words, percent).fits
    front = { on: fm.combine, combined: fm.combine && fits, percent, long: fm.combine && !fits ? { percent, stepBack: stepBackPercent(words, percent) } : null }
  }
  if (front?.combined) {
    const fm = frontMatterOf(book)
    push({
      kind: 'title',
      layout: 'title-dedication',
      itemIds: [],
      photoIds: [],
      photos: [],
      blocks: [],
      badges: [],
      facts: [],
      chapter: '',
      ...(fm.color ? { color: fm.color } : {}),
      ...(front.percent !== 100 ? { captionSize: front.percent / 100 } : {}),
    })
  } else push({ kind: 'title', layout: 'title', itemIds: [], photoIds: [], photos: [], blocks: [], badges: [], facts: [], chapter: '' })
  // A dedication goes on page 3, a right page, with page 2 left blank.
  if (book.dedication?.trim() && !front?.combined) {
    push(blank())
    push({ kind: 'dedication', layout: 'dedication', itemIds: [], photoIds: [], photos: [], blocks: [], badges: [], facts: [], chapter: '' })
  }

  // The opener shows the trip's cover photo, else the trip's first photo.
  const photoByPath = new Map<string, BookPhoto>()
  for (const v of views) for (const p of v.photos) photoByPath.set(p.photo.storage_path, p.photo)
  const opener = (trip: BookTrip) => {
    const cover =
      (trip.cover_photo_path ? photoByPath.get(trip.cover_photo_path) : undefined) ??
      included.find((v) => v.trip?.id === trip.id && v.photos.length > 0)?.photos[0].photo
    push({
      kind: 'chapter',
      layout: 'opener',
      itemIds: [],
      photoIds: [],
      photos: cover ? [{ photo: cover, focalX: DEFAULT_FOCAL, focalY: DEFAULT_FOCAL, zoom: 1 }] : [],
      blocks: [],
      badges: [],
      facts: [],
      chapter: trip.title,
      trip,
    })
  }

  // A custom chapter divider: the opener layout on a right page, with the
  // item's first photo, title and date.
  const customOpener = (v: ItemView) => {
    const chapterPage = isChapterPage(v.item)
    // A chapter page (059) may be pinned to a left page; older dividers always go on the right, as before.
    ensureSide(chapterPage ? v.item.pin_side ?? 'right' : 'right')
    const title = v.item.custom_title?.trim() || ''
    const first = v.photos[0]
    push({
      ...(chapterPage ? { chapterPage: chapterView(v.item, []) } : {}),
      kind: 'chapter',
      layout: 'opener',
      itemIds: [v.item.id],
      photoIds: first ? [first.photo.id] : [],
      photos: first ? [slotFor(v, first.photo, bookTimes)] : [],
      blocks: [],
      badges: [],
      facts: [],
      chapter: title,
      opener: {
        label: '',
        title,
        dateLine: printedDate(v) ? format(parse(v.entry.entry_date, 'yyyy-MM-dd', new Date()), 'MMMM d, yyyy') : '',
      },
    })
    customChapter = title || null
  }

  let currentTrip: string | null = null
  const openedTrips = new Set<string>()
  const tripRepeats = new Map<string, string>()
  if (book.trip_id && bookTrip) {
    ensureSide('right')
    opener(bookTrip)
    currentTrip = bookTrip.id
  }

  // A short, photo-free day that could share a page.
  const quietCandidate = (v: ItemView) =>
    !v.custom && v.photos.length === 0 && !v.milestone && !v.item.layout_override && !v.item.split_authors && !v.item.pin_side && v.words > 0 &&
    !(v.item.page_breaks?.length) && !(v.item.left_out?.length) && !v.item.combine

  for (let i = 0; i < included.length; i++) {
    const v = included[i]
    // Custom items never open or close a trip; they sit inside whatever is around them.
    if (v.custom) {
      if (v.item.custom_style === 'chapter') customOpener(v)
      else {
        if (v.item.pin_side) ensureSide(v.item.pin_side)
        const n = combineAt(i)
        if (n > 1) i += n - 1
        else placeEntry(v)
      }
      continue
    }
    const tripId = v.trip?.id ?? null
    if (!book.trip_id && tripId !== currentTrip) {
      if (v.trip) {
        if (openedTrips.has(v.trip.id)) tripRepeats.set(v.item.id, v.trip.title)
        openedTrips.add(v.trip.id)
        ensureSide('right')
        opener(v.trip)
      }
      currentTrip = tripId
    }

    if (v.item.pin_side) ensureSide(v.item.pin_side)

    const days = combineAt(i)
    if (days > 1) {
      i += days - 1
      continue
    }

    const next = included[i + 1]
    // Never two quiet pages in a row: the day after one goes on its own page.
    if (
      quietCandidate(v) && next && quietCandidate(next) && lastLayout() !== 'two-quiet' && lastLayout() !== 'combined-days' &&
      (book.trip_id || (next.trip?.id ?? null) === tripId)
    ) {
      const half = (x: ItemView): QuietHalf => {
        const blocks = x.sections
          .filter((s) => s.words > 0)
          .map((s) => ({ sectionId: s.section.id, author: s.author, tokens: s.tokens }))
        return { itemId: x.item.id, entryDate: x.entry.entry_date, heading: x.heading.title, dateLine: x.heading.dateLine, badges: badgesFor(blocks, x.authors), blocks }
      }
      const page = draft({
        kind: 'entry',
        layout: 'two-quiet',
        itemIds: [v.item.id, next.item.id],
        photoIds: [],
        photos: [],
        blocks: [],
        badges: [],
        facts: [],
        chapter: chapterLabel(v, customChapter),
        quiet: [half(v), half(next)],
      })
      // Text sizes (060): a quiet pair takes its first day's first-page size.
      const qs = textFactorAt(book, v.item, 0, 0).factor
      if (qs !== 1) page.textSize = qs
      const total = blockWords(pageFitBlocks(page))
      if (fitWords(page) >= total) {
        push(page)
        i++
        continue
      }
    }

    placeEntry(v)
  }

  // Chapter pages (059): their "What's next" rows come from the pages that print after them.
  if (pages.some((p) => p.chapterPage)) fillChapterPages(pages, new Map(included.map((v) => [v.item.id, v])))

  // The printer's page rule (054): blank pages at the end up to a multiple of page_multiple (an even count by
  // default, as before) and at least page_min.
  const content = pages.length
  const target = pageTarget(pages.length, book.page_multiple, book.page_min)
  while (pages.length < target) push(blank())
  // What sharing the page saves: page 2 and 3 go and every later page keeps its side, so the content is two pages shorter.
  const frontMatter: FrontMatterState | undefined = front && {
    ...front,
    saves: front.combined ? pageTarget(content + 2, book.page_multiple, book.page_min) - pages.length : pages.length - pageTarget(content - 2, book.page_multiple, book.page_min),
  }

  // Groups whose lead does not print, or prints inside another group: their days print on their own.
  for (const v of views) {
    const listed = v.item.combine?.with ?? []
    if (listed.length > 0 && !combined.has(v.item.id)) combined.set(v.item.id, apartGroup(v.item.id, [...listed]))
  }

  // Photo sizes (049): applied after the pages are laid out, as crops are, so they never change the words on a page.
  // A page with fewer photos than its layout's slots gets them too: its photos share the empty slots' space by default.
  const viewById = new Map(included.map((v) => [v.item.id, v]))
  // Left-out pages (050) get them too, so they show as they would print.
  const swapped = new Map<BookPage, BookPage>()
  for (const list of [pages, leftOut]) {
    list.forEach((page, k) => {
      if (page.itemIds.length !== 1 || page.quiet) return
      const sizes = viewById.get(page.itemIds[0])?.item.photo_sizes
      if ((sizes && sizes.length > 0) || page.photos.length < LAYOUTS[page.layout].slots.length) {
        list[k] = applySizes(page, sizes, fit?.room)
        swapped.set(page, list[k])
      }
    })
  }
  // Page colors (056): after the sizes, on the pages as they print; a color never changes what prints where.
  colorPages(
    seq.map((p0) => swapped.get(p0) ?? p0),
    new Map(views.map((v) => [v.item.id, v.item])),
  )
  // Caption sizes (060): inside the photo slots, so put on the pages afterwards, as colors are.
  sizePages(
    seq.map((p0) => swapped.get(p0) ?? p0),
    new Map(views.map((v) => [v.item.id, v.item])),
    book,
  )
  const allByItem = new Map<string, BookPage[]>()
  for (const p0 of seq) {
    const p = swapped.get(p0) ?? p0
    for (const id of p.itemIds) allByItem.set(id, [...(allByItem.get(id) ?? []), p])
  }
  // What left-out pages hold (050): their words, and the photos that print on none of the item's other pages.
  const leftOutWords = new Map<string, number>()
  const leftOutPhotos = new Map<string, Set<string>>()
  for (const p of leftOut) {
    const id = p.itemIds[0]
    leftOutWords.set(id, (leftOutWords.get(id) ?? 0) + blockWords(p.blocks))
    const printed = new Set((allByItem.get(id) ?? []).filter((q) => !q.leftOut).flatMap((q) => q.photoIds))
    const set = leftOutPhotos.get(id) ?? new Set<string>()
    for (const photoId of p.photoIds) if (!printed.has(photoId)) set.add(photoId)
    if (set.size) leftOutPhotos.set(id, set)
  }

  // An item that was not laid out on its own pages (a shared quiet page) uses none of its picks.
  for (const v of included) {
    if (!version && !layoutsByItem.has(v.item.id) && (v.item.page_layouts?.length ?? 0) > 0) {
      const count = pagesByItem.get(v.item.id)?.length ?? 0
      layoutsByItem.set(v.item.id, { count, counts: { 0: count }, applied: [], paused: [...v.item.page_layouts] })
    }
  }

  return {
    pages,
    pagesByItem,
    flagsByItem: flagItems(book, views, pages, layoutsByItem, !!fit, { allByItem, leftOutWords, leftOutPhotos }, combined),
    layoutsByItem,
    tripRepeats,
    includedCount: included.length,
    measured: !!fit,
    leftOut,
    allByItem,
    leftOutWords,
    leftOutPhotos,
    combined,
    autoLayouts,
    ...(frontMatter ? { frontMatter } : {}),
  }
}

/**
 * A version's later-page picks (Stage 4): each of the master's picks in force goes on the first later page of
 * the segment that holds one of its photos now, counted against the segment's pages now; a pick whose photos
 * are all gone is dropped (never paused). A later segment's first-page pick is kept as it is.
 */
export function followPicks(master: VersionPick[], own: BookPageLayout[] | null | undefined, segPages: BookPage[], seg: number): BookPageLayout[] {
  const out: BookPageLayout[] = (own ?? []).filter((pl) => pl.seg === seg && pl.page === 0 && seg > 0)
  const taken = new Set<number>()
  for (const pick of master) {
    if (pick.seg !== seg) continue
    const want = new Set(pick.photos)
    const j = segPages.findIndex((p, k) => k >= 1 && !taken.has(k) && p.photoIds.some((id) => want.has(id)))
    if (j < 0) continue
    taken.add(j)
    out.push({ seg, page: j, layout: pick.layout, of: segPages.length })
  }
  return out
}

/** The soft flag for combined days whose text runs past one page (051), until Keep 2 pages. */
export const combineOverflowFlag = (pages: number): ItemFlag => ({ kind: 'combine-overflow', severity: 'soft', label: `Combined days run onto ${pages} pages` })

/** The soft flag for a group whose listed days do not all follow its first day now (051). */
export const COMBINE_APART_FLAG: ItemFlag = { kind: 'combine-apart', severity: 'soft', label: 'Combined days moved apart' }

/** The hard flag for a left-out range whose text cannot be found (050): its text prints. */
export const LEFT_OUT_LOST_FLAG: ItemFlag = { kind: 'leftout-lost', severity: 'hard', label: 'Left-out page lost its place' }

/** The soft flag for photo sizes that no page of the item uses now (its photos or layout changed). */
export const SIZES_UNUSED_FLAG: ItemFlag = { kind: 'sizes-unused', severity: 'soft', label: 'Photo sizes not used' }

/** The soft flag for a page that leaves the slots it has no photo for empty (its layout has more slots than photos). */
export const EMPTY_SLOT_FLAG: ItemFlag = { kind: 'empty-slot', severity: 'soft', label: 'Empty photo space' }

/** Whether any of these pages prints an empty photo space. */
export const hasEmptySpace = (pages: BookPage[]): boolean => pages.some((p) => p.emptySlots === 'blank')

/** Whether any of the item's stored photo sizes matches none of its pages. */
export function sizesUnusedOn(list: BookItem['photo_sizes'] | null | undefined, pages: BookPage[]): boolean {
  return unusedSizes(list, pages).length > 0
}

/** One placed photo's print readings at its current zoom and focal point. */
export interface PhotoReading {
  index: number
  photoId: string
  /** Effective DPI at the shown size; null when the photo size is unknown. */
  dpi: number | null
  crop: CropReading | null
}

/** DPI and crop loss for every photo on a page, as placed. */
/**
 * The printed size in inches (with bleed) of the photo in slot `index`: the
 * slot where it prints under the page's Edge safety (pageSlot() in edge.ts;
 * bleed is added only on edges it still touches), less the caption line
 * under it on light pages.
 */
export function printedSlotInches(book: Book, page: BookPage, index: number): { w: number; h: number } | null {
  const slot = pageSlot(page, index)
  if (!slot) return null
  const inches = slotInches(slot, trimInches(book.trim_size), Number(book.bleed_in) || 0)
  if (!page.photos[index]?.caption || captionPlace(page.layout, index, slot) !== 'under') return inches
  return { w: inches.w, h: Math.max(0.1, inches.h - CAPTION_BAND_PX / 96) }
}

/**
 * The short side, in px, of the photo in slot `index` as it prints: where
 * the geometry puts it (Edge safety, photo sizes, shared space), less a
 * caption line under it. Null for a slot with no photo.
 */
export function printedShortPx(page: BookPage, index: number): number | null {
  const p = page.photos[index]
  const r = p ? pageSlot(page, index) : null
  if (!r) return null
  const w = r.w * PAGE_WIDTH_PX
  const h = r.h * PAGE_WIDTH_PX - (p.caption && captionPlace(page.layout, index, r) === 'under' ? CAPTION_BAND_PX : 0)
  return Math.min(w, h)
}

/** The "Small photo" flag for a photo's short side in px, or null at 1.5 in (MIN_PHOTO_PX) or more. Soft: pickers no longer offer such layouts, pages laid out before keep theirs. */
export function smallFlag(px: number): ItemFlag | null {
  if (px >= MIN_PHOTO_PX - 0.5) return null
  return { kind: 'small-photo', severity: 'soft', label: `Small photo (${(px / 96).toFixed(1)} in)` }
}

/** The smallest short side, in px, of the photos on these pages; Infinity with none. */
export function smallestPrinted(pages: BookPage[]): number {
  let min = Infinity
  for (const page of pages) page.photos.forEach((_, i) => {
    const px = printedShortPx(page, i)
    if (px !== null) min = Math.min(min, px)
  })
  return min
}

/** The photos on a page whose caption is shortened (ellipsis), by index. */
export function cutCaptions(page: BookPage, measured: boolean): number[] {
  const out: number[] = []
  page.photos.forEach((p, i) => {
    const slot = pageSlot(page, i)
    if (!p.caption || !slot) return
    const place = captionPlace(page.layout, i, slot)
    const labelX = place === 'corner' ? labelSpot(page.layout, pagePhotoPx(page, i), page.side, page.edge).x : undefined
    // A larger caption (060) is wider by the same share; the floor keeps a smaller one at its design size.
    const grow = page.captionSize && page.captionSize !== 1 ? scaledPx(CAPTION_FONT_PX, page.captionSize) / CAPTION_FONT_PX : 1
    if (captionCut(p.caption, place, (slot.w * PAGE_WIDTH_PX) / grow, measured, labelX === undefined ? undefined : labelX / grow)) out.push(i)
  })
  return out
}

export function photoReadings(book: Book, page: BookPage): PhotoReading[] {
  return page.photos.map((p, index) => {
    const px = photoPixels(p.photo)
    const inches = printedSlotInches(book, page, index)
    if (!px || !inches) return { index, photoId: p.photo.id, dpi: null, crop: null }
    const f = focalOf(p, inches.w, inches.h)
    // A straightened photo (rotate.ts) is scaled up to cover its frame, which spreads its pixels further.
    const tilt = p.photo.turn?.straighten && clampZoom(p.zoom) >= 1 ? coverScale(inches, photoBox(px, inches, f.focalX, f.focalY, p.zoom), p.photo.turn.straighten) : 1
    return {
      index,
      photoId: p.photo.id,
      dpi: shownDpi(px, inches, p.zoom) / tilt,
      crop: cropReading(px, inches, f.focalX, f.focalY, p.zoom),
    }
  })
}

/**
 * How each photo would print in a layout's slots, for the automatic choice
 * of a photo template (templateChoice.ts): the share it loses where it
 * prints (as the crop flag reads it, centered on its faces when it has
 * them) and whether the crop cuts into its faces.
 */
export function slotScores(book: Book, layout: LayoutId, photos: PagePhoto[], side: 'left' | 'right', edge: EdgeSafety): SlotScore[] {
  const page: BookPage = {
    number: 0,
    side,
    kind: 'continued',
    layout,
    itemIds: [],
    photoIds: photos.map((p) => p.photo.id),
    photos,
    blocks: [],
    badges: [],
    facts: [],
    chapter: '',
    edge,
  }
  return photos.map((p, i) => {
    const px = photoPixels(p.photo)
    const inches = printedSlotInches(book, page, i)
    if (!px || !inches) return { lost: 0, facesCut: false }
    const f = focalOf(p, inches.w, inches.h)
    const lost = cropReading(px, inches, f.focalX, f.focalY, p.zoom).lost
    const facesCut = !!p.face && !facesShow(p.face, visibleRegion(px, inches, f.focalX, f.focalY, p.zoom))
    return { lost, facesCut }
  })
}

/** The page with its photos in the stored order `order` (photo ids) when it was arranged to fit (053); else the page itself. */
export function storedPage(p: BookPage, order: string[]): BookPage {
  if (p.arrange !== 'arranged') return p
  const at = new Map(order.map((id, k) => [id, k]))
  const pairs = p.photoIds.map((id, k) => ({ id, photo: p.photos[k] })).sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0))
  return { ...p, photoIds: pairs.map((x) => x.id), photos: pairs.map((x) => x.photo) }
}

/**
 * How one photo prints in slot `slot` of a template holding `n` photos (for
 * "Arrange photos to fit", 053): slotScores() of a page with this photo in
 * that slot. A slot's size reads only its own photo (its caption line), so
 * the other places can hold the same photo.
 */
export function slotScoreAt(book: Book, layout: LayoutId, photo: PagePhoto, slot: number, n: number, side: 'left' | 'right', edge: EdgeSafety): SlotScore {
  const photos = Array.from({ length: n }, () => photo)
  return slotScores(book, layout, photos, side, edge)[slot]
}

/** The share of a photo the crop flag starts at on this page: AUTO_CROP_LIMIT on a photo template picked by shape, else CROP_SOFT. */
export const cropLimit = (page: Pick<BookPage, 'autoTemplate'> | null | undefined): number => (page?.autoTemplate ? AUTO_CROP_LIMIT : CROP_SOFT)

/** The low-DPI flag for a DPI, or null when it prints well. */
export function dpiFlag(dpi: number): ItemFlag | null {
  if (dpi >= DPI_SOFT) return null
  return { kind: 'low-dpi', severity: dpi < DPI_HARD ? 'hard' : 'soft', label: `${Math.round(dpi)} DPI` }
}

/** The crop-loss flag for a reading, or null when little is cut off (`limit`: cropLimit() of its page). */
export function cropFlag(r: CropReading, limit: number = CROP_SOFT): ItemFlag | null {
  if (r.lost <= limit) return null
  return { kind: 'crop-loss', severity: r.lost > CROP_HARD ? 'hard' : 'soft', label: cropLabel(r) }
}

function flagItems(
  book: Book,
  views: ItemView[],
  pages: BookPage[],
  layoutsByItem: Map<string, PageLayoutState>,
  measured: boolean,
  left: Pick<Pagination, 'allByItem' | 'leftOutWords' | 'leftOutPhotos'>,
  combined: Map<string, CombinedGroup>,
): Map<string, ItemFlag[]> {
  // Lowest DPI and largest crop loss each item's photos get where they landed.
  const minDpi = new Map<string, number>()
  const worstCrop = new Map<string, CropReading>()
  // Items with a photo caption shortened (ellipsis) where it landed.
  const cut = new Set<string>()
  // The smallest short side each item's photos print at (a page shared by two items counts for both).
  const smallest = new Map<string, number>()
  // A photo's readings count for its own item on a page several items share (combined days with photos), else for the page's items.
  const own = new Map(views.map((v) => [v.item.id, new Set(v.photos.map((p) => p.photo.id))]))
  const owners = (page: BookPage, photoId: string): string[] =>
    page.itemIds.length > 1 ? page.itemIds.filter((id) => own.get(id)?.has(photoId)).slice(0, 1) : page.itemIds
  for (const page of pages) {
    for (const i of cutCaptions(page, measured)) for (const itemId of owners(page, page.photos[i].photo.id)) cut.add(itemId)
    page.photos.forEach((p, i) => {
      const px = printedShortPx(page, i)
      if (px !== null) for (const itemId of owners(page, p.photo.id)) smallest.set(itemId, Math.min(smallest.get(itemId) ?? Infinity, px))
    })
    // A photo template picked by shape flags crops from AUTO_CROP_LIMIT (templateChoice.ts), every other page from CROP_SOFT.
    const limit = cropLimit(page)
    for (const r of photoReadings(book, page)) {
      for (const itemId of owners(page, r.photoId)) {
        if (r.dpi !== null) minDpi.set(itemId, Math.min(minDpi.get(itemId) ?? Infinity, r.dpi))
        if (r.crop && r.crop.lost > limit && r.crop.lost > (worstCrop.get(itemId)?.lost ?? -1)) worstCrop.set(itemId, r.crop)
      }
    }
  }

  // Photos printed by more than one included item (a photo only on a left-out page, 050, prints nowhere).
  const printedIds = (v: ItemView) => {
    const hidden = left.leftOutPhotos.get(v.item.id)
    return v.photos.map((p) => p.photo.id).filter((id) => !hidden?.has(id))
  }
  const uses = new Map<string, number>()
  for (const v of views) {
    if (!v.item.included) continue
    for (const id of new Set(printedIds(v))) uses.set(id, (uses.get(id) ?? 0) + 1)
  }

  const out = new Map<string, ItemFlag[]>()
  for (const v of views) {
    const flags: ItemFlag[] = []
    // Custom text pages and chapters are photo-less by choice; an empty custom page is worth a flag.
    if (!v.custom && v.photos.length === 0) flags.push({ kind: 'no-photo', severity: 'soft', label: 'No photo' })
    if (v.custom && v.item.custom_style === 'page' && v.photos.length === 0 && v.words === 0) {
      flags.push({ kind: 'empty-page', severity: 'soft', label: 'Empty page' })
    }
    // The words that print: left-out pages (050) do not count.
    const words = v.words - (left.leftOutWords.get(v.item.id) ?? 0)
    // At a larger journal text size (060) the page holds fewer words, so the flag comes sooner (and later at a smaller one).
    const first = (left.allByItem.get(v.item.id) ?? []).find((p) => !p.leftOut && p.blocks.length > 0)
    const f = first?.textSize ?? 1
    const limit = longTextLimit(LONG_TEXT_WORDS, f)
    if (words > limit) flags.push({ kind: 'long-text', severity: 'soft', label: f === 1 ? `${words} words` : `${words} words (text at ${Math.round(f * 100)} percent)` })
    // Text too long for its page at its size (060): never cut, it runs onto the next page until "Continue" or a smaller size.
    const long = (left.allByItem.get(v.item.id) ?? []).filter((p) => !p.leftOut && p.sizeLong)
    if (long.length) flags.push({ kind: 'size-long', severity: 'hard', label: `Text too long at this size (page ${long.map((p) => p.number).join(', ')})` })
    const dpi = minDpi.get(v.item.id)
    const dpiF = dpi !== undefined ? dpiFlag(dpi) : null
    if (dpiF) flags.push(dpiF)
    // Only readings over their page's limit are kept.
    const crop = worstCrop.get(v.item.id)
    const cropF = crop ? cropFlag(crop, 0) : null
    if (cropF) flags.push(cropF)
    const least = smallest.get(v.item.id)
    const smallF = least !== undefined ? smallFlag(least) : null
    if (smallF) flags.push(smallF)
    if (v.item.included && printedIds(v).some((id) => (uses.get(id) ?? 0) > 1)) {
      flags.push({ kind: 'duplicate-photo', severity: 'soft', label: 'Duplicate photo' })
    }
    if (v.textChanged) flags.push({ kind: 'text-changed', severity: 'hard', label: 'Text changed since hiding' })
    if (v.copyChanged || v.heading.changed) flags.push({ kind: 'journal-changed', severity: 'hard', label: 'Journal changed since you edited' })
    if (v.breaks.lost.length > 0) flags.push({ kind: 'break-lost', severity: 'hard', label: 'Page break lost its place' })
    if (v.leftOut.lost.length > 0) flags.push(LEFT_OUT_LOST_FLAG)
    if (cut.has(v.item.id)) flags.push({ kind: 'caption-cut', severity: 'soft', label: 'Caption shortened' })
    // Sizes kept for a left-out page (050) are in use: the page comes back with them.
    if (v.item.included && sizesUnusedOn(v.item.photo_sizes, left.allByItem.get(v.item.id) ?? [])) flags.push(SIZES_UNUSED_FLAG)
    if (v.item.included && hasEmptySpace(pages.filter((p) => p.itemIds.includes(v.item.id)))) flags.push(EMPTY_SLOT_FLAG)
    if (v.item.included && (layoutsByItem.get(v.item.id)?.paused.length ?? 0) > 0) {
      flags.push({ kind: 'layouts-paused', severity: 'hard', label: 'Page layouts paused' })
    }
    // Combined days (051), on the group's lead.
    const group = combined.get(v.item.id)
    if (group && group.overflow && v.item.combine?.overflow !== 'continue') flags.push(combineOverflowFlag(group.pages))
    if (group && group.apart.length > 0) flags.push(COMBINE_APART_FLAG)
    out.set(v.item.id, flags)
  }
  return out
}

/**
 * Flags for each photo as placed, by item then photo id: low DPI and crop
 * loss where the photo landed, and a duplicate flag when another included
 * item uses the same photo. The review screen's thumbnails show these.
 */
export function photoFlagsByItem(
  book: Book,
  views: ItemView[],
  pages: BookPage[],
  leftOutPhotos?: Map<string, Set<string>>,
): Map<string, Map<string, ItemFlag[]>> {
  const out = new Map<string, Map<string, ItemFlag[]>>()
  const own = new Map(views.map((v) => [v.item.id, new Set(v.photos.map((p) => p.photo.id))]))
  const add = (itemId: string, photoId: string, flag: ItemFlag) => {
    const byPhoto = out.get(itemId) ?? new Map<string, ItemFlag[]>()
    const list = byPhoto.get(photoId) ?? []
    const same = list.findIndex((f) => f.kind === flag.kind)
    if (same < 0) list.push(flag)
    else if (flag.severity === 'hard' && list[same].severity === 'soft') list[same] = flag
    byPhoto.set(photoId, list)
    out.set(itemId, byPhoto)
  }
  for (const page of pages) {
    for (const r of photoReadings(book, page)) {
      const itemId = page.itemIds.find((id) => own.get(id)?.has(r.photoId))
      if (!itemId) continue
      const dpi = r.dpi !== null ? dpiFlag(r.dpi) : null
      if (dpi) add(itemId, r.photoId, dpi)
      const crop = r.crop ? cropFlag(r.crop, cropLimit(page)) : null
      if (crop) add(itemId, r.photoId, crop)
      const px = printedShortPx(page, r.index)
      const small = px !== null ? smallFlag(px) : null
      if (small) add(itemId, r.photoId, small)
    }
  }
  // Only photos that print count (a photo only on a left-out page, 050, prints nowhere).
  const printed = (v: ItemView) => v.photos.filter((p) => !leftOutPhotos?.get(v.item.id)?.has(p.photo.id))
  const uses = new Map<string, number>()
  for (const v of views) {
    if (!v.item.included) continue
    for (const id of new Set(printed(v).map((p) => p.photo.id))) uses.set(id, (uses.get(id) ?? 0) + 1)
  }
  for (const v of views) {
    if (!v.item.included) continue
    for (const p of printed(v)) {
      if ((uses.get(p.photo.id) ?? 0) > 1) add(v.item.id, p.photo.id, { kind: 'duplicate-photo', severity: 'soft', label: 'Also in another entry' })
    }
  }
  return out
}
