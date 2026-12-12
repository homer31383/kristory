import { savesLine } from './frontMatter'
import { chapterGeometry, moreLine } from './chapterPage'
import { format, parse } from 'date-fns'
import type { Book, BookAudience, BookItemAudience, BookPhotoAudience } from '../types'
import { DPI_HARD, DPI_SOFT, LAYOUTS, MIN_PHOTO_PX, PAGE_WIDTH_PX } from './catalog'
import { FULL_PAGE_LAYOUTS, SAFE_PX, edgeSafety, pagePhotoPx, photoRectPx } from './edge'
import type { ItemView } from './model'
import { cropFlag, cropLimit, cutCaptions, dpiFlag, photoReadings, printedShortPx, type BookPage, type FlagKind, type Pagination } from './paginate'
import { EVERYONE, MASTER, type VersionGap, type VersionId } from './versions'
import { pageColorOf } from './pageColor'
import { sizeLimitPages } from './textSize'
import type { CoverStyle } from './tokens'
import { COVER_STRENGTH_DEFAULT, type CoverData } from './layouts/cover'
import { coverDpi, coverDraw, isStrong } from './coverLook'

/**
 * The book check (Stage 5): what to look at before printing one version of
 * the book, each with the page to go to, and the counts and print cost per
 * version. Pure: reads a laid-out version (or the master), never writes.
 *
 * Levels: 'fix' prints badly or not as meant (a photo under 150 DPI, the
 * page limit passed, a hard item flag); 'check' is worth a look (a small
 * photo, a photo printed twice, a photo to the trim under Safe margins, text
 * that runs on); 'note' is how the book is made (blank pages the book adds).
 */

export type CheckLevel = 'fix' | 'check' | 'note'
export type CheckKind =
  | 'over-limit'
  | 'front-saves'
  | 'front-long'
  | 'estimating'
  | 'small-photo'
  | 'low-dpi'
  | 'crop-loss'
  | 'used-twice'
  | 'edge'
  | 'edge-off'
  | 'bleed'
  | 'no-photos'
  | 'overflow'
  | 'caption-cut'
  | 'locked-gap'
  | 'empty-space'
  | 'audience-untagged'
  | 'blank'
  | 'page-rule'
  | 'item-flag'
  | 'chapter-empty'
  | 'chapter-more'
  | 'size-long'
  | 'size-limit'
  | 'cover-dpi'

export interface CheckItem {
  /** Stable within one list (kind, page, item, photo). */
  key: string
  level: CheckLevel
  kind: CheckKind
  label: string
  detail?: string
  /** The page to go to; null for the whole book. */
  page: number | null
  itemId: string | null
  photoId: string | null
  /** A link under the line (056: the bleed line's "Book settings"). */
  link?: { label: string; href: string }
}

export interface CheckInput {
  /** The version's book (its wording and settings). */
  book: Book
  pagination: Pagination
  views: ItemView[]
  /** The fitter has measured the text (else word estimates). */
  measured: boolean
  as: VersionId
  audiences: BookAudience[]
  photoTags: BookPhotoAudience[]
  itemAudiences: BookItemAudience[]
  /** The master's items, for "no photos in this version" (a version only). */
  masterViews?: ItemView[]
  /** Locked pages whose photos share the space (a version only). */
  gaps?: Map<number, VersionGap>
  /** The version's covers (photo-only covers: a strong cover photo's DPI and bleed); missing: the covers are not checked. */
  cover?: { cover: CoverData; style: CoverStyle }
}

/** The covers whose photo prints strong (over 60 percent, to the edge), with their DPI at the cover size. */
export function strongCovers(c: { cover: CoverData; style: CoverStyle } | undefined): { which: 'front' | 'back'; label: string; dpi: number | null; photoId: string }[] {
  if (!c) return []
  const out: { which: 'front' | 'back'; label: string; dpi: number | null; photoId: string }[] = []
  for (const which of ['front', 'back'] as const) {
    const photo = which === 'front' ? c.cover.frontPhoto : c.cover.backPhoto
    const d = coverDraw(c.style, which, (which === 'front' ? c.cover.frontStrength : c.cover.backStrength) ?? COVER_STRENGTH_DEFAULT, which === 'front' ? c.cover.frontSide : c.cover.backSide, !!photo)
    if (!photo || !isStrong(d.strength)) continue
    const box = photoRectPx(which === 'front' ? 'cover-b' : 'back-b', 0, 'right', edgeSafety(c.cover.edge))!
    out.push({ which, label: which === 'front' ? 'the front cover' : 'the back cover', dpi: coverDpi(photo.photo, box, photo.focalX, photo.focalY), photoId: photo.photo.id })
  }
  return out
}

const RANK: Record<CheckLevel, number> = { fix: 0, check: 1, note: 2 }
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** An item as people know it: a custom page by its title, an entry by its date ("Jul 4"). */
export function itemName(v: ItemView | undefined): string {
  if (!v) return 'A page'
  if (v.item.kind === 'custom') {
    const t = v.item.custom_title?.trim()
    if (t) return t
    if (v.item.custom_date) return `Page of ${shortDate(v.item.custom_date)}`
    return 'Custom page'
  }
  return shortDate(v.entry.entry_date)
}
const shortDate = (d: string) => {
  const date = parse(d, 'yyyy-MM-dd', new Date())
  return Number.isNaN(date.getTime()) ? d : format(date, 'MMM d')
}

/** Item flags the check lists as they are (hard ones to fix, these soft ones to check); the rest it reads per page. */
const PER_PAGE: FlagKind[] = ['low-dpi', 'crop-loss', 'small-photo', 'duplicate-photo', 'caption-cut', 'empty-slot', 'combine-overflow', 'size-long']
const SOFT_LISTED: FlagKind[] = ['empty-page', 'combine-apart', 'text-changed']

/** Does this photo print within 0.25 in of the trim on any side? */
function nearTrim(page: BookPage, i: number): boolean {
  const r = pagePhotoPx(page, i)
  if (r.w <= 0 || r.h <= 0) return false
  const t = SAFE_PX - 0.5
  return r.x < t || r.y < t || PAGE_WIDTH_PX - (r.x + r.w) < t || PAGE_WIDTH_PX - (r.y + r.h) < t
}

/** Page numbers in words: "page 3", "pages 3, 5 and 9", the first 12 and "N more". */
export function pageList(numbers: number[]): string {
  if (numbers.length === 1) return `page ${numbers[0]}`
  const shown = numbers.slice(0, 12)
  const more = numbers.length - shown.length
  if (more > 0) return `pages ${shown.join(', ')} and ${more} more`
  return `pages ${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

/** Why the book put a blank page here: what comes after it. */
function blankReason(next: BookPage | undefined): string {
  if (next?.kind === 'dedication') return 'so the dedication prints on a right page'
  if (next?.kind === 'chapter') return `so the chapter page prints on a ${next.side} page`
  return 'so the next page prints on the side picked for it'
}

/** Everything to look at in one version (or the master), book-wide first, then in page order. */
export function bookChecks(input: CheckInput): CheckItem[] {
  const { book, pagination, views, measured, as } = input
  const pages = pagination.pages
  const viewById = new Map(views.map((v) => [v.item.id, v]))
  const out: CheckItem[] = []
  const add = (c: Omit<CheckItem, 'key'>) =>
    out.push({ ...c, key: `${c.kind}|${c.page ?? ''}|${c.itemId ?? ''}|${c.photoId ?? ''}|${out.length}` })
  const ownerOf = (page: BookPage, photoId: string | null): string | null => {
    if (photoId) for (const id of page.itemIds) if (viewById.get(id)?.photos.some((p) => p.photo.id === photoId)) return id
    return page.itemIds[0] ?? null
  }

  // ── The whole book ──
  const limit = book.page_limit
  if (limit > 0 && pages.length > limit)
    add({
      level: 'fix',
      kind: 'over-limit',
      label: `${pages.length} pages: ${pages.length - limit} over the page limit of ${limit}`,
      detail: 'Leave out pages or entries, or raise the page limit in book settings.',
      page: limit + 1,
      itemId: null,
      photoId: null,
    })
  // "Title and dedication on one page" (061): what it saves, or why it cannot share the page.
  const fm = input.pagination.frontMatter
  if (fm?.combined)
    add({ level: 'note', kind: 'front-saves', label: `Title and dedication on one page: ${savesLine(fm.saves).toLowerCase()}`, detail: 'The dedication prints under the title on page 1.', page: 1, itemId: null, photoId: null })
  if (fm?.long)
    add({
      level: 'check',
      kind: 'front-long',
      label: 'Dedication is too long to share this page',
      detail: `It prints on its own page, as before.${fm.long.stepBack !== null ? ` At ${fm.long.stepBack}% it would fit under the title.` : ' Shorten it, or use separate pages.'} Book wording has Step back and Use separate pages.`,
      page: 1,
      itemId: null,
      photoId: null,
    })
  if (!measured)
    add({ level: 'note', kind: 'estimating', label: 'The text is still being measured', detail: 'Page counts may change a little once it is.', page: null, itemId: null, photoId: null })

  // Audiences with no tagged photos: their version has no photos of its own.
  const tagged = new Set(input.photoTags.map((t) => t.audience_id))
  const restricted = new Map<string, number>()
  for (const r of input.itemAudiences) restricted.set(r.audience_id, (restricted.get(r.audience_id) ?? 0) + 1)
  for (const a of input.audiences) {
    if (as !== MASTER && as !== a.id) continue
    if (tagged.has(a.id)) continue
    const own = restricted.get(a.id) ?? 0
    add({
      level: 'check',
      kind: 'audience-untagged',
      label: `${a.name} has no tagged photos`,
      detail: own
        ? `Its version is Everyone only plus ${plural(own, 'page')} kept for it. Tag photos to give it its own.`
        : 'Its version is the same as Everyone only. Tag photos to give it its own.',
      page: null,
      itemId: null,
      photoId: null,
    })
  }

  // Photos to the trim: one line for the book when Edge safety is off (as designed, many do).
  const edge = edgeSafety(book.edge_safety)
  if (edge === 'off') {
    let photos = 0
    const onPages: number[] = []
    for (const page of pages) {
      const n = page.photos.filter((_, i) => nearTrim(page, i)).length
      if (n) {
        photos += n
        onPages.push(page.number)
      }
    }
    if (photos)
      add({
        level: 'check',
        kind: 'edge-off',
        label: `Edge safety is off: ${plural(photos, 'photo')} on ${plural(onPages.length, 'page')} run within 0.25 in of the trim`,
        detail: 'The printer may cut up to 0.125 in. Safe margins in book settings keeps photos, text and page numbers inside.',
        page: onPages[0],
        itemId: null,
        photoId: null,
      })
  }

  // Colored backgrounds (056): every page whose background is not white runs its color to the trim, so it
  // needs bleed; the PDF has none yet, so the printer has to add it. One line for the book.
  const colored = pages.filter((p) => p.kind !== 'blank' && pageColorOf(p) !== 'white').map((p) => p.number)
  // Photo-only covers: a cover whose photo prints strong runs it to the edge, full bleed.
  const covers = strongCovers(input.cover)
  const coverWords = covers.length === 2 ? 'The front and back covers print their photo' : covers.length ? `${covers[0].label.replace(/^the/, 'The')} prints its photo` : ''
  if (colored.length || covers.length)
    add({
      level: 'check',
      kind: 'bleed',
      label: `Needs bleed on the printer's side`,
      detail: `${colored.length ? `${plural(colored.length, 'page')} ${colored.length === 1 ? 'has' : 'have'} a colored background to the edge (${pageList(colored)}). ` : ''}${covers.length ? `${coverWords} to the edge, full bleed. ` : ''}The PDF has no bleed yet, so the printer has to extend the ${colored.length && covers.length ? 'color and the cover photo' : colored.length ? 'color' : 'photo'} past the trim, or a thin white edge can show where the ${colored.length ? 'page' : 'cover'} is cut. Decide about bleed in Book settings.`,
      page: colored[0] ?? null,
      itemId: null,
      photoId: null,
      link: { label: 'Book settings: bleed', href: `/book/${book.id}/settings#bleed` },
    })

  // A strong cover photo prints over the whole cover: its DPI at the cover size, as a page photo's (200 soft, 150 hard).
  for (const c of covers)
    if (c.dpi !== null && c.dpi < DPI_SOFT)
      add({
        level: c.dpi < DPI_HARD ? 'fix' : 'check',
        kind: 'cover-dpi',
        label: `Low resolution on ${c.label}: ${Math.round(c.dpi)} DPI`,
        detail: `The cover photo prints over the whole 7 in cover, so it needs ${DPI_SOFT} DPI or more. Choose a larger photo, or lower its strength so it prints faint.`,
        page: null,
        itemId: null,
        photoId: c.photoId,
      })

  // ── Page by page ──
  const uses = new Map<string, number[]>()
  for (const page of pages) for (const id of page.photoIds) uses.set(id, [...(uses.get(id) ?? []), page.number])
  const seen = new Map<string, number>()

  // Text sizes (060): pages whose own size would go past a limit at the book's base are held at the limit.
  const held = sizeLimitPages(book, views, pages)
  if (held.length)
    add({
      level: 'check',
      kind: 'size-limit',
      label: `${plural(held.length, 'page')} held at a text size limit`,
      detail: `With the book's text size, ${pageList(held)} would go past the smallest or largest size, so ${held.length === 1 ? 'it is' : 'they are'} held at the limit. Open Text size in the panel to set ${held.length === 1 ? 'it' : 'them'} again.`,
      page: held[0],
      itemId: null,
      photoId: null,
    })

  for (const page of pages) {
    // Text sizes (060): larger text that no longer fits its page runs onto the next one (never cut) until chosen.
    if (page.sizeLong)
      add({
        level: 'fix',
        kind: 'size-long',
        label: 'Text is too long for this page at this size',
        detail: `At ${page.sizeLong.at} percent the text runs onto the next page; it fits at ${page.sizeLong.fitsAt} percent. Continue it on the next page, or step the size back (Text size in the panel).`,
        page: page.number,
        itemId: page.itemIds[0] ?? null,
        photoId: null,
      })
    const readings = photoReadings(book, page)
    page.photos.forEach((p, i) => {
      const id = p.photo.id
      const owner = ownerOf(page, id)
      const px = printedShortPx(page, i)
      if (px !== null && px < MIN_PHOTO_PX - 0.5)
        add({
          level: 'check',
          kind: 'small-photo',
          label: `Small photo: ${(px / 96).toFixed(1)} in on its short side`,
          detail: '1.5 in is the smallest the layouts offer now. Pick another layout or fewer photos for this page.',
          page: page.number,
          itemId: owner,
          photoId: id,
        })
      const r = readings[i]
      const dpi = r?.dpi != null ? dpiFlag(r.dpi) : null
      if (dpi && r?.dpi != null)
        add({
          level: dpi.severity === 'hard' ? 'fix' : 'check',
          kind: 'low-dpi',
          label: `Low resolution: ${Math.round(r.dpi)} DPI (${DPI_SOFT} is the target)`,
          detail: dpi.severity === 'hard' ? 'It will look soft in print. Use a larger copy, zoom out, or give it a smaller slot.' : 'It may look a little soft in print.',
          page: page.number,
          itemId: owner,
          photoId: id,
        })
      const crop = r?.crop ? cropFlag(r.crop, cropLimit(page)) : null
      if (crop?.severity === 'hard')
        add({ level: 'fix', kind: 'crop-loss', label: `Cropped hard: ${crop.label}`, detail: 'Most of the photo is cut off. Zoom out or pick a layout closer to its shape.', page: page.number, itemId: owner, photoId: id })
      // Listed once, at its second print.
      const at = uses.get(id) ?? []
      seen.set(id, (seen.get(id) ?? 0) + 1)
      if (seen.get(id) === 2)
        add({
          level: 'check',
          kind: 'used-twice',
          label: `Photo printed twice (pages ${[...new Set(at)].join(' and ')})`,
          detail: at[0] === at[1] ? 'It is on this page twice.' : 'Take it off one of the pages if that is not on purpose.',
          page: at[1],
          itemId: owner,
          photoId: id,
        })
      if (edge === 'safe' && nearTrim(page, i))
        add({
          level: 'check',
          kind: 'edge',
          label: `Photo runs to the trim (${FULL_PAGE_LAYOUTS.includes(page.layout) ? LAYOUTS[page.layout].label : 'Bleed on purpose'})`,
          detail: 'Keep faces and anything important out of the outer 0.25 in; the printer may cut up to 0.125 in.',
          page: page.number,
          itemId: owner,
          photoId: id,
        })
    })
    for (const i of measured ? cutCaptions(page, true) : [])
      add({
        level: 'check',
        kind: 'caption-cut',
        label: 'Caption shortened to fit',
        detail: 'It prints cut with an ellipsis. Shorten it, or give the photo a wider slot.',
        page: page.number,
        itemId: ownerOf(page, page.photos[i].photo.id),
        photoId: page.photos[i].photo.id,
      })
    const gap = input.gaps?.get(page.number)
    if (gap)
      add({
        level: 'check',
        kind: 'locked-gap',
        label: `Locked page: ${plural(gap.missing, 'photo')} not in this version`,
        detail: 'The layout stays as picked and the other photos share the space. Unlock it in the master to let the page re-flow.',
        page: page.number,
        itemId: page.itemIds[0] ?? null,
        photoId: null,
      })
    if (page.emptySlots === 'blank')
      add({
        level: 'check',
        kind: 'empty-space',
        label: 'Photo space left empty',
        detail: 'The layout has more slots than photos and Leave them empty is chosen.',
        page: page.number,
        itemId: page.itemIds[0] ?? null,
        photoId: null,
      })
    // Chapter pages (059): one with nothing after it, and a "What's next" list too long for the page.
    const cp = page.chapterPage
    if (cp && cp.rows.length === 0)
      add({
        level: 'check',
        kind: 'chapter-empty',
        label: 'Chapter page with nothing after it',
        detail: 'No dated or titled page follows before the next chapter page or the end of the book.',
        page: page.number,
        itemId: cp.itemId,
        photoId: null,
      })
    else if (cp && cp.list) {
      const g = chapterGeometry(cp, page.photos.length > 0)
      if (g.more > 0)
        add({
          level: 'note',
          kind: 'chapter-more',
          label: `What's next shows ${g.shown} of ${cp.rows.length} days`,
          detail: `The page ends with "${moreLine(g.more)}". A shorter intro, no photo or dates only make room for more.`,
          page: page.number,
          itemId: cp.itemId,
          photoId: null,
        })
    }
  }

  // Blank pages: the ones at the end come from the printer's page rule, the others put a page on its side.
  let content = pages.length
  while (content > 0 && pages[content - 1].kind === 'blank') content--
  pages.forEach((page, k) => {
    if (page.kind !== 'blank' || k >= content) return
    add({ level: 'note', kind: 'blank', label: `Blank page, ${blankReason(pages[k + 1])}`, page: page.number, itemId: null, photoId: null })
  })
  const padded = pages.length - content
  if (padded > 0) {
    const rule = [
      (book.page_multiple ?? 2) > 1 ? `pages in multiples of ${book.page_multiple ?? 2}` : null,
      book.page_min ? `at least ${book.page_min} pages` : null,
    ].filter(Boolean)
    add({
      level: 'note',
      kind: 'page-rule',
      label: `${plural(padded, 'blank page')} at the end for the printer's page rule`,
      detail: rule.length ? `The rule: ${rule.join(', ')}.` : undefined,
      page: content + 1,
      itemId: null,
      photoId: null,
    })
  }

  // ── Item by item ──
  for (const v of views) {
    const id = v.item.id
    const first = pagination.pagesByItem.get(id)?.[0] ?? null
    if (first === null) continue
    for (const f of pagination.flagsByItem.get(id) ?? []) {
      if (f.kind === 'combine-overflow')
        add({
          level: 'check',
          kind: 'overflow',
          label: `${itemName(v)}: ${f.label}`,
          detail: 'The days do not fit on one page. Keep the pages, split the days or separate them (Days on this page).',
          page: first,
          itemId: id,
          photoId: null,
        })
      else if (PER_PAGE.includes(f.kind)) continue
      else if (f.severity === 'hard' || SOFT_LISTED.includes(f.kind))
        add({ level: f.severity === 'hard' ? 'fix' : 'check', kind: 'item-flag', label: `${itemName(v)}: ${f.label}`, page: first, itemId: id, photoId: null })
    }
    // A page with no photos in this version, where the master has some.
    if (input.masterViews && as !== MASTER) {
      const m = input.masterViews.find((x) => x.item.id === id)
      if (m && m.photos.length > 0 && v.photos.length === 0)
        add({
          level: 'check',
          kind: 'no-photos',
          label: `${itemName(v)} has no photos in this version`,
          detail: `${plural(m.photos.length, 'photo')} in the master, all tagged for ${as === EVERYONE ? 'audiences' : 'other audiences'}. It prints as text only.`,
          page: first,
          itemId: id,
          photoId: null,
        })
    }
  }

  return out.sort((a, b) => {
    if ((a.page === null) !== (b.page === null)) return a.page === null ? -1 : 1
    if (a.page !== null && b.page !== null && a.page !== b.page) return a.page - b.page
    return RANK[a.level] - RANK[b.level]
  })
}

/** How many of each level a list has. */
export function checkCounts(list: CheckItem[]): Record<CheckLevel, number> {
  const out: Record<CheckLevel, number> = { fix: 0, check: 0, note: 0 }
  for (const c of list) out[c.level]++
  return out
}

/**
 * The next thing to look at (Next problem): notes are left out. After the
 * current one while its page is on screen, else the first on or after the
 * pages on screen; after the last, the first again. Null when there is none.
 */
export function nextProblem(list: CheckItem[], current: string | null, shownPages: number[]): CheckItem | null {
  const todo = list.filter((c) => c.page !== null && c.level !== 'note')
  if (todo.length === 0) return null
  const k = current ? todo.findIndex((c) => c.key === current) : -1
  if (k >= 0 && shownPages.includes(todo[k].page!)) return todo[(k + 1) % todo.length]
  const from = shownPages.length ? Math.min(...shownPages) : 0
  return todo.find((c) => c.page! >= from) ?? todo[0]
}

export const LEVEL_LOOK: Record<CheckLevel, { label: string; bg: string; fg: string }> = {
  fix: { label: 'Fix', bg: '#FCE8E6', fg: '#B3261E' },
  check: { label: 'Check', bg: '#FFF4E5', fg: '#8A5300' },
  note: { label: 'Note', bg: 'var(--bg-page)', fg: 'var(--text-secondary)' },
}

/** "2 to fix, 5 to check, 3 notes", or "Nothing to fix or check". */
export function checkLine(list: CheckItem[]): string {
  const c = checkCounts(list)
  const parts = [c.fix ? `${c.fix} to fix` : null, c.check ? `${c.check} to check` : null, c.note ? plural(c.note, 'note') : null].filter(Boolean)
  if (!c.fix && !c.check) return c.note ? `Nothing to fix or check (${plural(c.note, 'note')})` : 'Nothing to fix or check'
  return parts.join(', ')
}

/** The print page's title, which Chrome offers as the PDF's file name: "Summer 2026 (Krista's family)"; the master is the title alone. */
export const printTitle = (title: string, version: string | null) => (version ? `${title} (${version})` : title)

// ── Counts and the print estimate ──

export interface PrintCost {
  /** pages x price_per_page + cover_price; null when neither price is set. */
  total: number | null
  perPage: number | null
  cover: number | null
}

const priceOf = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** The print estimate from the book's own prices (055); no price is built in. */
export function printCost(pages: number, book: Pick<Book, 'price_per_page' | 'cover_price'>): PrintCost {
  const perPage = priceOf(book.price_per_page)
  const cover = priceOf(book.cover_price)
  if (perPage === null && cover === null) return { total: null, perPage, cover }
  return { total: Math.round(((perPage ?? 0) * pages + (cover ?? 0)) * 100) / 100, perPage, cover }
}

/** A price as it is typed: two decimals, no currency (the prices say what it is in). */
export const money = (n: number) => n.toFixed(2)

/** What a price field holds: a number of 0 or more with up to 2 decimals, '' for none, else undefined (not valid). */
export function parsePrice(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.')
  if (t === '') return null
  if (!/^\d{1,8}(\.\d{0,2})?$/.test(t)) return undefined
  return Math.round(Number(t) * 100) / 100
}

export interface VersionCount {
  as: VersionId
  name: string
  pages: number
  /** Photos that print (each once). */
  photos: number
  cost: PrintCost
  fix: number
  check: number
  /** Pages "Title and dedication on one page" saves (061); 0 when it is off or cannot. */
  saves: number
}

/** One row of the counts table. */
export function versionCount(input: CheckInput, name: string): VersionCount {
  const list = bookChecks(input)
  const c = checkCounts(list)
  const pages = input.pagination.pages.length
  return {
    as: input.as,
    name,
    pages,
    photos: new Set(input.pagination.pages.flatMap((p) => p.photoIds)).size,
    cost: printCost(pages, input.book),
    saves: input.pagination.frontMatter?.combined ? input.pagination.frontMatter.saves : 0,
    fix: c.fix,
    check: c.check,
  }
}
