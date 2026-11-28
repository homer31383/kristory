import { format, parse } from 'date-fns'
import type { Book, BookItem, BookPhotoSlot } from '../types'
import {
  DPI_HARD,
  DPI_SOFT,
  LAYOUTS,
  PAGE_WIDTH_PX,
  chooseLayout,
  isEntryLayout,
  slotInches,
  trimInches,
  type LayoutId,
} from './catalog'
import { tokensText, type Token } from './text'
import { TYPE, authorMarks } from './tokens'
import { CROP_HARD, CROP_SOFT, DEFAULT_FOCAL, clampZoom, cropLabel, cropReading, shownDpi, type CropReading } from './crop'
import {
  isPortrait,
  photoPixels,
  type AuthorKey,
  type BookPhoto,
  type BookTrip,
  type ItemSegment,
  type ItemView,
} from './model'
import { pageOf } from './photoPages'
import { printedSeg, segCaption, segOf } from './breaks'
import { applyPageLayouts, type PageLayoutState } from './pageLayouts'
import { CAPTION_BAND_PX, captionCut, captionPlace, photoCaption, type CaptionPlace } from './captions'
import { applySizes, unusedSizes, type EmptySlots, type PageSizes } from './sizes'
import { edgeSafety, labelSpot, pagePhotoPx, pageSlot, type EdgeSafety, type LabelSpot } from './edge'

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
}

export interface BookPage {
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
  milestone?: { title: string } | null
  trip?: BookTrip
  quiet?: QuietHalf[]
  /**
   * Body type scale under 1 when the page was set slightly smaller so a
   * short overflow fits (never under TYPE.bodyMinSize).
   */
  textScale?: number
  /** True for blanks the paginator added for side rules or an even count. */
  auto?: boolean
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

export type FlagKind = 'no-photo' | 'empty-page' | 'long-text' | 'low-dpi' | 'crop-loss' | 'duplicate-photo' | 'text-changed' | 'journal-changed' | 'layouts-paused' | 'break-lost' | 'caption-cut' | 'sizes-unused' | 'empty-slot'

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
}

const LONG_TEXT_WORDS = 180
/** Room the second author's rule and spacing take, for estimates. */
const SECOND_AUTHOR_WORDS = 15
const QUIET_MAX_WORDS = LAYOUTS['two-quiet'].textWords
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
  if (page.quiet) return page.quiet.every((q) => blockWords(q.blocks) <= QUIET_MAX_WORDS) ? total : 0
  const scale = page.textScale ?? 1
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

export function paginate(book: Book, views: ItemView[], bookTrip?: BookTrip | null, fit?: FitFn | null): Pagination {
  const fitWords: FitFn = fit ?? estimateFit
  // Edge safety (048) changes where things print, so the fitter measures every page with it.
  const edge = edgeSafety(book.edge_safety)
  // "Show time on all photos" (046); a photo's own show_time overrides it.
  const bookTimes = !!book.show_photo_times
  // Initial badges only for 'badge_colors'; the other settings print none.
  const withBadges = authorMarks(book.author_marks) === 'badge_colors'
  const badgesFor = (blocks: PageBlock[], fallback: AuthorKey[]) => (withBadges ? badgesOf(blocks, fallback) : [])
  const pages: BookPage[] = []
  const pagesByItem = new Map<string, number[]>()

  const push = (p: Omit<BookPage, 'number' | 'side'>) => {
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
  const nextSide = () => ((pages.length + 1) % 2 === 1 ? 'right' : 'left')
  const blank = (): Omit<BookPage, 'number' | 'side'> => ({
    kind: 'blank', layout: 'blank', itemIds: [], photoIds: [], photos: [], blocks: [], badges: [], facts: [], chapter: '', auto: true,
  })
  const ensureSide = (side: 'left' | 'right') => {
    if (nextSide() !== side) push(blank())
  }
  // A page about to be pushed, with the number and side it will get.
  const draft = (p: Omit<BookPage, 'number' | 'side'>): BookPage => ({
    ...p,
    number: pages.length + 1,
    side: nextSide(),
    edge,
  })

  const lastLayout = () => pages[pages.length - 1]?.layout ?? null

  // Fills a body page from the cursor (its blocks already hold the rest of
  // the text). A short leftover is pulled onto the page at a slightly
  // smaller size; a longer one continues on the next page.
  const fillBody = (page: BookPage, cursor: Cursor, atLeastOne: boolean) => {
    const total = remainingCount(cursor)
    const n = Math.min(fitWords(page), total)
    if (n < total && total - n <= SHRINK_MAX_WORDS) {
      for (const scale of SHRINK_SCALES) {
        if (fitWords({ ...page, textScale: scale }) >= total) {
          page.textScale = scale
          page.blocks = take(cursor, total)
          return
        }
      }
    }
    page.blocks = take(cursor, atLeastOne ? Math.max(1, n) : n)
  }

  // The title of the last custom chapter divider, used as the folio label after it.
  let customChapter: string | null = null

  // Photo pages of up to `max` photos (layouts chosen as for any page); `full` forces one full photo.
  const photoPages = (photos: BookPhoto[], v: ItemView, base: PageBase, badges: AuthorKey[], grids: boolean, full: boolean) => {
    let rest = photos
    while (rest.length > 0) {
      const chunk = rest.slice(0, grids ? 6 : 4)
      const next: LayoutId =
        full && rest.length === 1
          ? 'full-bleed'
          : chooseLayout(
              { photoCount: chunk.length, portraitCount: chunk.filter(isPortrait).length, words: 0, milestone: false, grids },
              lastLayout(),
            )
      const n = LAYOUTS[next].slots.length
      const more = rest.slice(0, n)
      push({
        ...base,
        kind: 'continued',
        layout: next,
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

    parts.forEach((part, k) => {
      const cursor: Cursor = {
        blocks: part.sections.map((s) => ({ sectionId: s.section.id, author: s.author, tokens: s.tokens })),
        bi: 0,
        wi: 0,
      }
      const words = remainingCount(cursor)
      const override = k === 0 && isEntryLayout(firstPick) ? (firstPick as LayoutId) : null
      const fullFirst = k === 0 && !!firstGroup?.full && part.photos.length === 1 && words === 0
      const layout: LayoutId =
        override ??
        (fullFirst
          ? 'full-bleed'
          : chooseLayout(
              {
                photoCount: part.photos.length,
                portraitCount: part.photos.filter(isPortrait).length,
                words,
                milestone: first && k === 0 && !!v.milestone,
                grids: byHand,
              },
              lastLayout(),
            ))
      const def = LAYOUTS[layout]
      const placed = part.photos.slice(0, def.slots.length)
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
      })
      if (def.text === 'body' && firstPage.blocks.length) fillBody(firstPage, cursor, false)
      push(firstPage)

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
        fillBody(page, cursor, true)
        push(page)
      }

      // Photos that do not fit continue on photo pages.
      photoPages(rest, v, base, partBadges, byHand, false)
    })

    // Photo pages placed by hand, after the text, in order.
    for (const g of laterGroups) photoPages(g.photos, v, base, lastBadges, true, g.full)
    return lastBadges
  }

  const placeEntry = (v: ItemView) => {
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
      const segStart = pages.length
      placeSegment(v, S, base, si === 0)
      const segPages = pages.slice(segStart)
      segPages.forEach((p, k) => {
        p.seg = S.seg
        p.segPage = k
      })
      state.counts[S.seg] = segPages.length
      const r = applyPageLayouts(v.item.page_layouts, segPages, S.seg)
      state.applied.push(...r.applied)
      state.paused.push(...r.paused)
    })
    const inForce = new Set(v.segments.map((S) => S.seg))
    for (const pl of v.item.page_layouts ?? []) if (!inForce.has(pl.seg)) state.paused.push(pl)
    state.count = state.counts[0] ?? 0
    layoutsByItem.set(v.item.id, state)
  }

  const included = views.filter((v) => v.item.included)

  push({ kind: 'title', layout: 'title', itemIds: [], photoIds: [], photos: [], blocks: [], badges: [], facts: [], chapter: '' })
  // A dedication goes on page 3, a right page, with page 2 left blank.
  if (book.dedication?.trim()) {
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
    ensureSide('right')
    const title = v.item.custom_title?.trim() || ''
    const first = v.photos[0]
    push({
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
    !(v.item.page_breaks?.length)

  for (let i = 0; i < included.length; i++) {
    const v = included[i]
    // Custom items never open or close a trip; they sit inside whatever is around them.
    if (v.custom) {
      if (v.item.custom_style === 'chapter') customOpener(v)
      else {
        if (v.item.pin_side) ensureSide(v.item.pin_side)
        placeEntry(v)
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

    const next = included[i + 1]
    // Never two quiet pages in a row: the day after one goes on its own page.
    if (
      quietCandidate(v) && next && quietCandidate(next) && lastLayout() !== 'two-quiet' &&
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
      const total = blockWords(pageFitBlocks(page))
      if (fitWords(page) >= total) {
        push(page)
        i++
        continue
      }
    }

    placeEntry(v)
  }

  if (pages.length % 2 === 1) push(blank())

  // Photo sizes (049): applied after the pages are laid out, as crops are, so they never change the words on a page.
  // A page with fewer photos than its layout's slots gets them too: its photos share the empty slots' space by default.
  const viewById = new Map(included.map((v) => [v.item.id, v]))
  pages.forEach((page, k) => {
    if (page.itemIds.length !== 1 || page.quiet) return
    const list = viewById.get(page.itemIds[0])?.item.photo_sizes
    if ((list && list.length > 0) || page.photos.length < LAYOUTS[page.layout].slots.length) pages[k] = applySizes(page, list, fit?.room)
  })

  // An item that was not laid out on its own pages (a shared quiet page) uses none of its picks.
  for (const v of included) {
    if (!layoutsByItem.has(v.item.id) && (v.item.page_layouts?.length ?? 0) > 0) {
      const count = pagesByItem.get(v.item.id)?.length ?? 0
      layoutsByItem.set(v.item.id, { count, counts: { 0: count }, applied: [], paused: [...v.item.page_layouts] })
    }
  }

  return {
    pages,
    pagesByItem,
    flagsByItem: flagItems(book, views, pages, layoutsByItem, !!fit),
    layoutsByItem,
    tripRepeats,
    includedCount: included.length,
    measured: !!fit,
  }
}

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

/** The photos on a page whose caption is shortened (ellipsis), by index. */
export function cutCaptions(page: BookPage, measured: boolean): number[] {
  const out: number[] = []
  page.photos.forEach((p, i) => {
    const slot = pageSlot(page, i)
    if (!p.caption || !slot) return
    const place = captionPlace(page.layout, i, slot)
    const labelX = place === 'corner' ? labelSpot(page.layout, pagePhotoPx(page, i), page.side, page.edge).x : undefined
    if (captionCut(p.caption, place, slot.w * PAGE_WIDTH_PX, measured, labelX)) out.push(i)
  })
  return out
}

export function photoReadings(book: Book, page: BookPage): PhotoReading[] {
  return page.photos.map((p, index) => {
    const px = photoPixels(p.photo)
    const inches = printedSlotInches(book, page, index)
    if (!px || !inches) return { index, photoId: p.photo.id, dpi: null, crop: null }
    return {
      index,
      photoId: p.photo.id,
      dpi: shownDpi(px, inches, p.zoom),
      crop: cropReading(px, inches, p.focalX, p.focalY, p.zoom),
    }
  })
}

/** The low-DPI flag for a DPI, or null when it prints well. */
export function dpiFlag(dpi: number): ItemFlag | null {
  if (dpi >= DPI_SOFT) return null
  return { kind: 'low-dpi', severity: dpi < DPI_HARD ? 'hard' : 'soft', label: `${Math.round(dpi)} DPI` }
}

/** The crop-loss flag for a reading, or null when little is cut off. */
export function cropFlag(r: CropReading): ItemFlag | null {
  if (r.lost <= CROP_SOFT) return null
  return { kind: 'crop-loss', severity: r.lost > CROP_HARD ? 'hard' : 'soft', label: cropLabel(r) }
}

function flagItems(
  book: Book,
  views: ItemView[],
  pages: BookPage[],
  layoutsByItem: Map<string, PageLayoutState>,
  measured: boolean,
): Map<string, ItemFlag[]> {
  // Lowest DPI and largest crop loss each item's photos get where they landed.
  const minDpi = new Map<string, number>()
  const worstCrop = new Map<string, CropReading>()
  // Items with a photo caption shortened (ellipsis) where it landed.
  const cut = new Set<string>()
  for (const page of pages) {
    if (cutCaptions(page, measured).length > 0) for (const itemId of page.itemIds) cut.add(itemId)
    for (const r of photoReadings(book, page)) {
      for (const itemId of page.itemIds) {
        if (r.dpi !== null) minDpi.set(itemId, Math.min(minDpi.get(itemId) ?? Infinity, r.dpi))
        if (r.crop && r.crop.lost > (worstCrop.get(itemId)?.lost ?? -1)) worstCrop.set(itemId, r.crop)
      }
    }
  }

  // Photos used by more than one included item.
  const uses = new Map<string, number>()
  for (const v of views) {
    if (!v.item.included) continue
    for (const id of new Set(v.photos.map((p) => p.photo.id))) uses.set(id, (uses.get(id) ?? 0) + 1)
  }

  const out = new Map<string, ItemFlag[]>()
  for (const v of views) {
    const flags: ItemFlag[] = []
    // Custom text pages and chapters are photo-less by choice; an empty custom page is worth a flag.
    if (!v.custom && v.photos.length === 0) flags.push({ kind: 'no-photo', severity: 'soft', label: 'No photo' })
    if (v.custom && v.item.custom_style === 'page' && v.photos.length === 0 && v.words === 0) {
      flags.push({ kind: 'empty-page', severity: 'soft', label: 'Empty page' })
    }
    if (v.words > LONG_TEXT_WORDS) flags.push({ kind: 'long-text', severity: 'soft', label: `${v.words} words` })
    const dpi = minDpi.get(v.item.id)
    const dpiF = dpi !== undefined ? dpiFlag(dpi) : null
    if (dpiF) flags.push(dpiF)
    const crop = worstCrop.get(v.item.id)
    const cropF = crop ? cropFlag(crop) : null
    if (cropF) flags.push(cropF)
    if (v.item.included && v.photos.some((p) => (uses.get(p.photo.id) ?? 0) > 1)) {
      flags.push({ kind: 'duplicate-photo', severity: 'soft', label: 'Duplicate photo' })
    }
    if (v.textChanged) flags.push({ kind: 'text-changed', severity: 'hard', label: 'Text changed since hiding' })
    if (v.copyChanged || v.heading.changed) flags.push({ kind: 'journal-changed', severity: 'hard', label: 'Journal changed since you edited' })
    if (v.breaks.lost.length > 0) flags.push({ kind: 'break-lost', severity: 'hard', label: 'Page break lost its place' })
    if (cut.has(v.item.id)) flags.push({ kind: 'caption-cut', severity: 'soft', label: 'Caption shortened' })
    if (v.item.included && sizesUnusedOn(v.item.photo_sizes, pages.filter((p) => p.itemIds.includes(v.item.id)))) flags.push(SIZES_UNUSED_FLAG)
    if (v.item.included && hasEmptySpace(pages.filter((p) => p.itemIds.includes(v.item.id)))) flags.push(EMPTY_SLOT_FLAG)
    if (v.item.included && (layoutsByItem.get(v.item.id)?.paused.length ?? 0) > 0) {
      flags.push({ kind: 'layouts-paused', severity: 'hard', label: 'Page layouts paused' })
    }
    out.set(v.item.id, flags)
  }
  return out
}

/**
 * Flags for each photo as placed, by item then photo id: low DPI and crop
 * loss where the photo landed, and a duplicate flag when another included
 * item uses the same photo. The review screen's thumbnails show these.
 */
export function photoFlagsByItem(book: Book, views: ItemView[], pages: BookPage[]): Map<string, Map<string, ItemFlag[]>> {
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
      const crop = r.crop ? cropFlag(r.crop) : null
      if (crop) add(itemId, r.photoId, crop)
    }
  }
  const uses = new Map<string, number>()
  for (const v of views) {
    if (!v.item.included) continue
    for (const id of new Set(v.photos.map((p) => p.photo.id))) uses.set(id, (uses.get(id) ?? 0) + 1)
  }
  for (const v of views) {
    if (!v.item.included) continue
    for (const p of v.photos) {
      if ((uses.get(p.photo.id) ?? 0) > 1) add(v.item.id, p.photo.id, { kind: 'duplicate-photo', severity: 'soft', label: 'Also in another entry' })
    }
  }
  return out
}
