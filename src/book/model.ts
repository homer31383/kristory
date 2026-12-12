import type { Book, BookAuthors, BookItem, BookPhotoRow, BookPhotoSlot, BookTextCopy, EntryPhoto } from '../types'
import { hiddenTextChanged, sectionRich, tokensText, visibleTokens, wordCount, type RichText, type Token } from './text'
import { turnFace, turnedPhoto, type PhotoTurn, type QuarterTurn } from './rotate'
import { journalChangedSince } from './textCopy'
import { resolveBreaks, splitSegments, type BreakState } from './breaks'
import { PLAIN_HEADING, headingView, type HeadingView } from './heading'
import { resolveLeftOut, type LeftOutState } from './leftOutRanges'
import type { FaceBox } from './faceCrop'

// ── What the book reads from the journal ────────────────────────────────────

export interface BookTrip {
  id: string
  title: string
  start_date: string
  end_date: string
  cover_photo_path: string | null
}

export interface BookEntrySection {
  id: string
  user_id: string
  content: string | null
  updated_at: string
  user: { id: string; name: string } | null
}

export interface BookEntry {
  id: string
  entry_date: string
  sections: BookEntrySection[]
  photos: EntryPhoto[]
  tagged_items: { id: string; name: string; category: { id: string; name: string; emoji: string | null } | null }[]
  trip_entries: { trip: BookTrip | null }[]
}

/**
 * A photo the book can place, with the date of the entry it belongs to.
 * Book photos (book_photos, migration 037) use the same shape: id "b:<id>",
 * entry_id '', entry_date the day they were taken ('' when unknown).
 */
/**
 * A photo as the book uses it. `face`: the box around its faces (faceCrop.ts),
 * set by useBookPagination only while the book's "Center crops on faces" is
 * on (052) and the detector found faces in it.
 */
/**
 * `turn`: the photo as its slot turns it (rotate.ts; set only by buildItemView() and withItem() on a turned
 * placement): width, height and faces are already the turned photo's, so readers see its printed shape.
 */
export type BookPhoto = EntryPhoto & { entry_date: string; book_photo?: BookPhotoRow; face?: FaceBox | null; turn?: PhotoTurn }

/** Book photo ids in photo_ids and cover_choice carry this prefix; journal photo ids are bare uuids. */
export const BOOK_PHOTO_PREFIX = 'b:'

export function isBookPhotoId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(BOOK_PHOTO_PREFIX)
}

export function bookPhotoKey(rowId: string): string {
  return BOOK_PHOTO_PREFIX + rowId
}

/** The row id behind a "b:" key. */
export function bookPhotoRowId(key: string): string {
  return key.slice(BOOK_PHOTO_PREFIX.length)
}

/** A book_photos row as a photo the layouts can place. */
export function bookPhotoAsPhoto(row: BookPhotoRow): BookPhoto {
  return {
    id: bookPhotoKey(row.id),
    entry_id: '',
    user_id: row.created_by ?? '',
    storage_path: row.path,
    thumb_path: row.thumb_path ?? null,
    display_order: 0,
    created_at: row.created_at,
    width: row.width,
    height: row.height,
    print_path: row.print_path,
    print_width: row.print_width,
    print_height: row.print_height,
    taken_at: row.taken_at ?? null,
    entry_date: row.taken_at ? row.taken_at.slice(0, 10) : '',
    book_photo: row,
  }
}

/**
 * hero_photo_id references entry_photos, so a book photo hero is stored as
 * null. A photo kept off the page, or on a page left out of the book (050),
 * is never the hero.
 */
export function heroIdFor(slots: BookPhotoSlot[]): string | null {
  const first = slots.find((s) => !s.off && !s.out)?.photo_id ?? null
  return first && !isBookPhotoId(first) ? first : null
}

export interface BookMilestone {
  entry_id: string
  title: string
  milestone_type: string
}

export type AuthorKey = 'chris' | 'krista'

export function authorKey(name: string | null | undefined): AuthorKey | null {
  const n = (name ?? '').trim().toLowerCase()
  return n === 'chris' || n === 'krista' ? n : null
}

function authorAllowed(author: AuthorKey | null, include: BookAuthors): boolean {
  return include === 'both' || author === include
}

/** Pixel size the print will use: the print copy when there is one. */
export function photoPixels(p: EntryPhoto): { w: number; h: number } | null {
  if (p.print_path && p.print_width && p.print_height) return { w: p.print_width, h: p.print_height }
  if (p.width && p.height) return { w: p.width, h: p.height }
  return null
}

export function isPortrait(p: EntryPhoto): boolean {
  const px = photoPixels(p)
  return !!px && px.h > px.w
}

// sectionRich parses HTML, so cache it per section version.
const richCache = new Map<string, RichText>()
function richOf(s: BookEntrySection): RichText {
  const key = `${s.id}:${s.updated_at}`
  let rich = richCache.get(key)
  if (rich === undefined) {
    rich = sectionRich(s.content)
    richCache.set(key, rich)
  }
  return rich
}

// A book-only copy (042), cached by its HTML.
const copyCache = new Map<string, RichText>()
function richOfCopy(html: string): RichText {
  let rich = copyCache.get(html)
  if (rich === undefined) {
    rich = sectionRich(html)
    if (copyCache.size > 500) copyCache.clear()
    copyCache.set(html, rich)
  }
  return rich
}

// ── Per-item view ────────────────────────────────────────────────────────────

export interface ItemSectionView {
  section: BookEntrySection
  author: AuthorKey | null
  name: string
  /**
   * The book's active text, plain: the copy's when there is one (042), else
   * the journal's. Hidden-text offsets point into the journal text.
   */
  text: string
  /** The journal section's own plain text (the same as `text` without a copy). */
  journalText: string
  /** The book-only copy for this section, if any. */
  copy: BookTextCopy | null
  /** True when the journal text changed after the copy was made. */
  journalChanged: boolean
  /** Visible words with bold/italic marks, hidden passages removed. */
  tokens: Token[]
  visible: string
  words: number
  changed: boolean
}

export interface ItemView {
  item: BookItem
  /** For a custom item, a stand-in built by customEntry(): its date, one section of its body, no photos or tags. */
  entry: BookEntry
  /** True for custom pages and chapters (book_items.kind 'custom'). */
  custom: boolean
  sections: ItemSectionView[]
  authors: AuthorKey[]
  words: number
  /**
   * The photos that print, in order; a photo kept off the page (slot `off`)
   * is not here. A photo on a page left out of the book (slot `out`, 050) is:
   * its page is laid out in place and only left out of the printed pages.
   */
  photos: { slot: BookPhotoSlot; photo: BookPhoto }[]
  portraitCount: number
  trip: BookTrip | null
  milestone: BookMilestone | null
  categoryIds: string[]
  /** "Ate" style rows from the entry's tagged items. */
  facts: { label: string; value: string }[]
  textChanged: boolean
  /** Some section prints a book-only copy. */
  edited: boolean
  /** Some copy was made from journal text that has since changed. */
  copyChanged: boolean
  /** Page breaks (044) against the sections' active texts: in force, and lost. */
  breaks: BreakState
  /** A journal entry's book-only heading (045); custom pages use their own title. */
  heading: HeadingView
  /** Text pages left out of the printed book (050), against the sections' active texts: in force, and lost. */
  leftOut: LeftOutState
  /**
   * The text of each segment in force, in reading order (segment 0 first,
   * always present). Without breaks, one segment with every section.
   */
  segments: ItemSegment[]
}

/** One segment's share of the item's text: its sections with only their tokens in the segment. */
export interface ItemSegment {
  seg: number
  sections: ItemSectionView[]
  words: number
}

const FOOD_CATEGORIES = new Set(['restaurants', 'home cooking'])

/** Tagged items as label/value rows, food first, at most two rows. */
function entryFacts(entry: BookEntry): { label: string; value: string }[] {
  const groups = new Map<string, string[]>()
  for (const t of entry.tagged_items) {
    const cat = (t.category?.name ?? '').trim()
    if (!cat || !t.name?.trim()) continue
    const label = FOOD_CATEGORIES.has(cat.toLowerCase()) ? 'Ate' : cat
    const list = groups.get(label) ?? []
    if (!list.includes(t.name.trim())) list.push(t.name.trim())
    groups.set(label, list)
  }
  return [...groups.entries()]
    .sort((a, b) => (a[0] === 'Ate' ? -1 : b[0] === 'Ate' ? 1 : 0))
    .slice(0, 2)
    .map(([label, names]) => ({ label, value: names.join(', ') }))
}

/**
 * The sections the book prints, each with its active text: a copy in
 * `copies` replaces the journal text for its section.
 */
function entrySections(entry: BookEntry, include: BookAuthors, copies: BookTextCopy[] = []) {
  return entry.sections
    .map((s) => {
      const journal = richOf(s)
      const copy = copies.find((c) => c.section_id === s.id) ?? null
      const rich = copy ? richOfCopy(copy.html) : journal
      return { s, author: authorKey(s.user?.name), rich, text: rich.text, journal: journal.text, copy }
    })
    .filter((x) => x.text && authorAllowed(x.author, include))
    .sort((a, b) => (a.s.user?.name ?? '').localeCompare(b.s.user?.name ?? ''))
}

const CUSTOM_AUTHOR_NAME = { chris: 'Chris', krista: 'Krista', both: 'Chris & Krista', none: '' } as const

/** The section id of a custom item's body; hidden text and the fitter key on it. */
export function customSectionId(itemId: string): string {
  return `custom:${itemId}`
}

/**
 * A custom item as the entry shape the rest of the book code reads: its
 * date, its body as one section, no photos (they come from photo_ids), no
 * tags, no trip. Nothing here is a journal row.
 */
export function customEntry(item: BookItem): BookEntry {
  const name = CUSTOM_AUTHOR_NAME[item.custom_author] ?? ''
  return {
    id: customSectionId(item.id),
    entry_date: item.custom_date ?? '',
    sections:
      item.custom_style === 'chapter' || !item.custom_body
        ? []
        : [
            {
              id: customSectionId(item.id),
              user_id: '',
              content: item.custom_body,
              updated_at: item.updated_at,
              user: name ? { id: '', name } : null,
            },
          ],
    photos: [],
    tagged_items: [],
    trip_entries: [],
  }
}

const CUSTOM_AUTHORS: Record<BookItem['custom_author'], AuthorKey[]> = {
  chris: ['chris'],
  krista: ['krista'],
  both: ['chris', 'krista'],
  none: [],
}

/**
 * The view with its item replaced by a change not saved yet (a preview):
 * the photos are looked up again from its photo_ids, in `photoById` or among
 * the view's own. Text, page breaks and the heading are not rebuilt; a
 * change to those needs buildItemView().
 */
/** The photo as stored (a turned copy back to its own sizes and faces), for looking it up again. */
function unturned(p: BookPhoto | undefined): BookPhoto | undefined {
  if (!p || !p.turn) return p
  const quarter = p.turn.rotate === 90 || p.turn.rotate === 270
  const { turn: _t, ...rest } = p
  void _t
  return {
    ...rest,
    ...(quarter ? { width: p.height, height: p.width, print_width: p.print_height, print_height: p.print_width } : {}),
    ...(p.face ? { face: turnFace(p.face, ((360 - p.turn.rotate) % 360) as QuarterTurn) } : {}),
  }
}

export function withItem(view: ItemView, item: BookItem, photoById?: Map<string, BookPhoto>): ItemView {
  const own = new Map(view.photos.map((p) => [p.photo.id, p.photo]))
  const photos = item.photo_ids
    .filter((slot) => !slot.off)
    .map((slot) => ({ slot, photo: unturned(photoById?.get(slot.photo_id) ?? own.get(slot.photo_id)) }))
    .filter((x): x is { slot: BookPhotoSlot; photo: BookPhoto } => !!x.photo)
    .map((x) => ({ slot: x.slot, photo: turnedPhoto(x.photo, x.slot) }))
  return {
    ...view,
    item,
    photos,
    portraitCount: photos.filter((p) => isPortrait(p.photo)).length,
    leftOut: resolveLeftOut(item.left_out, view.sections.map((x) => ({ id: x.section.id, text: x.text }))),
  }
}

export function buildItemView(
  item: BookItem,
  entry: BookEntry,
  book: Book,
  photoById: Map<string, BookPhoto>,
  milestoneByEntry: Map<string, BookMilestone>,
): ItemView {
  const custom = item.kind === 'custom'
  // A custom page prints whatever the book's author setting; its author is only the badge.
  const sources = custom
    ? entry.sections
        .map((s) => ({ s, author: authorKey(s.user?.name), rich: richOf(s), text: richOf(s).text, journal: richOf(s).text, copy: null }))
        .filter((x) => x.text)
    : entrySections(entry, book.include_authors, item.text_copy ?? [])
  const sections: ItemSectionView[] = sources.map(({ s, author, rich, text, journal, copy }) => {
    // A copy already leaves its hidden passages out; its ranges stay in hidden_text, unused until Revert.
    const ranges = copy ? [] : item.hidden_text.filter((r) => r.section_id === s.id)
    const tokens = visibleTokens(rich, ranges)
    return {
      section: s,
      author,
      name: s.user?.name ?? '',
      text,
      journalText: journal,
      copy,
      journalChanged: !!copy && journalChangedSince(copy, journal),
      tokens,
      visible: tokensText(tokens),
      words: tokens.length,
      changed: hiddenTextChanged(text, ranges),
    }
  })

  // Page breaks (044) cut the sections into segments.
  const texts = sections.map((x) => ({ id: x.section.id, text: x.text }))
  const breaks = resolveBreaks(item.page_breaks, texts)
  const segments: ItemSegment[] = splitSegments(sections, breaks.applied).map((sg) => {
    const segSections = sg.parts.map(({ view: x, tokens }) => ({ ...x, tokens, visible: tokensText(tokens), words: tokens.length }))
    return { seg: sg.seg, sections: segSections, words: segSections.reduce((n, x) => n + x.words, 0) }
  })

  // Photos kept off the page (Remove from this page) stay on the item but never print.
  const photos = item.photo_ids
    .filter((slot) => !slot.off)
    .map((slot) => ({ slot, photo: photoById.get(slot.photo_id) }))
    .filter((x): x is { slot: BookPhotoSlot; photo: BookPhoto } => !!x.photo)
    // Turned in the book (rotate.ts): the photo as it prints; with no turn the same object.
    .map((x) => ({ slot: x.slot, photo: turnedPhoto(x.photo, x.slot) }))

  return {
    item,
    entry,
    custom,
    sections,
    authors: custom
      ? CUSTOM_AUTHORS[item.custom_author] ?? []
      : [...new Set(sections.filter((s) => s.words > 0).map((s) => s.author).filter((a): a is AuthorKey => !!a))],
    words: sections.reduce((n, s) => n + s.words, 0),
    photos,
    portraitCount: photos.filter((p) => isPortrait(p.photo)).length,
    trip: entry.trip_entries.find((te) => te.trip)?.trip ?? null,
    milestone: milestoneByEntry.get(entry.id) ?? null,
    categoryIds: [...new Set(entry.tagged_items.map((t) => t.category?.id).filter((id): id is string => !!id))],
    facts: entryFacts(entry),
    textChanged: sections.some((s) => s.changed),
    edited: sections.some((s) => !!s.copy),
    copyChanged: sections.some((s) => s.journalChanged),
    breaks,
    segments,
    heading: custom ? PLAIN_HEADING : headingView(item, entry.entry_date),
    leftOut: resolveLeftOut(item.left_out, texts),
  }
}

// ── Auto-draft ───────────────────────────────────────────────────────────────

/**
 * Sort key from the entry date: yyyymmdd * 10000 (migration 037 scaled the
 * old * 10 keys). Custom items take keys between, see customSortKey().
 */
export const DAY_SORT_SPAN = 10000

export function dateSortKey(entryDate: string): number {
  return Number(entryDate.replace(/-/g, '')) * DAY_SORT_SPAN
}

/**
 * A key strictly between `before` and `after` (either may be missing). Null
 * when there is no integer left between them; the caller then respaces.
 */
export function keyBetween(before: number | null, after: number | null): number | null {
  if (before === null && after === null) return 0
  if (before === null) return after! - DAY_SORT_SPAN / 2
  if (after === null) return before + DAY_SORT_SPAN / 2
  if (after - before < 2) return null
  return before + Math.floor((after - before) / 2)
}

export type DraftItem = Pick<
  BookItem,
  'book_id' | 'entry_id' | 'sort_key' | 'included' | 'hero_photo_id' | 'photo_ids'
> & { updated_by: string | null }

/**
 * The draft is a proposal: every entry gets a row, photos in journal order,
 * the first one as hero. Only entries with nothing to print for the chosen
 * authors (no text, no photos) start out skipped.
 */
export function draftItem(entry: BookEntry, book: Book, userId: string | null): DraftItem {
  const photos = [...entry.photos].sort((a, b) => a.display_order - b.display_order)
  const hasText = entrySections(entry, book.include_authors).some((x) => wordCount(x.text) > 0)
  return {
    book_id: book.id,
    entry_id: entry.id,
    sort_key: dateSortKey(entry.entry_date),
    included: hasText || photos.length > 0,
    hero_photo_id: photos[0]?.id ?? null,
    photo_ids: photos.map((p) => ({ photo_id: p.id })),
    updated_by: userId,
  }
}
