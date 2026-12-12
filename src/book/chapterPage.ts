import { format, parse } from 'date-fns'
import type { BookChapterPage, BookItem } from '../types'
import type { BookPage, PagePhoto } from './paginate'
import type { ItemView } from './model'
import { dateRangeLabel } from './layouts/cover'
import { fitScript, type ScriptFit } from './scriptFit'
import { sectionRich } from './text'
import { cleanText } from './str'

/**
 * Chapter pages (059): a custom chapter item (custom_style 'chapter') with
 * `chapter_page` set. It prints the trip opener's design (Opener.dc.html,
 * layout 'opener') with a title in the date headings' script, a subtitle
 * line (by default the dates of the pages that follow), an optional short
 * intro (custom_body, plain paragraphs) and an optional "What's next" list:
 * one row per day (or titled undated page) among the printed pages after it,
 * up to the next chapter page or chapter divider, or the end of the book.
 * The list is worked out from the pages as they print, after the book is
 * laid out (fillChapterPages()), so a version of the book lists only what
 * that version prints. Nothing about the list is stored but the choices.
 */

/** A chapter page: a custom chapter item with chapter_page set. Older chapter dividers have it null and print as before. */
export function isChapterPage(item: Pick<BookItem, 'kind' | 'custom_style' | 'chapter_page'>): boolean {
  return item.kind === 'custom' && item.custom_style === 'chapter' && item.chapter_page != null && typeof item.chapter_page === 'object'
}

/** The intro's longest length (characters): "plain, short". */
export const INTRO_MAX = 320
/** A typed row label's longest length. */
export const LABEL_MAX = 60
/** Thumbnails are on by default up to this many rows. */
export const THUMBS_AUTO_ROWS = 6

export interface ChapterRow {
  /** The row's day (yyyy-MM-dd), or `item:<id>` for an undated page with a title. */
  key: string
  date: string | null
  /** What prints after the date: the typed label, else the day's title (a heading or a custom page's title). */
  label: string
  /** The label as it would be without a typed one. */
  defaultLabel: string
  /** A label was typed for this day. */
  own: boolean
  /** The first photo of the day that prints, for the thumbnail. */
  photo: PagePhoto | null
  itemIds: string[]
  /** The printed page the day starts on. */
  pageNo: number
}

/** What a chapter page prints, set on its page (BookPage.chapterPage). */
export interface ChapterPageView {
  itemId: string
  title: string
  /** The subtitle as it prints ('' none). */
  subtitle: string
  /** The dates of the rows ("July 1 to 12, 2026"), the subtitle's default. */
  autoSubtitle: string
  /** The subtitle was typed (null in chapter_page means automatic). */
  ownSubtitle: boolean
  /** The intro's plain text, paragraphs joined by newlines. */
  intro: string
  list: boolean
  thumbs: boolean
  /** thumbs follows the row count (no choice stored). */
  thumbsAuto: boolean
  rows: ChapterRow[]
}

/** The intro's plain text from custom_body. */
export function introText(html: string | null | undefined): string {
  if (!html) return ''
  return cleanText(sectionRich(html).text.replace(/\n{2,}/g, '\n'))
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** custom_body for an intro typed as plain text: one paragraph per line; null when empty. */
export function introHtml(text: string): string | null {
  const lines = text.slice(0, INTRO_MAX).split(/\n+/).map((l) => l.trim()).filter(Boolean)
  return lines.length ? lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('') : null
}

/** chapter_page with a change, defaults left out (an empty object still marks a chapter page). */
export function withChapter(cp: BookChapterPage | null | undefined, patch: Partial<BookChapterPage>): BookChapterPage {
  const next: BookChapterPage = { ...(cp ?? {}), ...patch }
  const out: BookChapterPage = {}
  if (next.subtitle != null) out.subtitle = next.subtitle.slice(0, 200)
  if (next.list === 'off') out.list = 'off'
  if (typeof next.thumbs === 'boolean') out.thumbs = next.thumbs
  const labels = (next.labels ?? []).filter((l) => l && typeof l.date === 'string' && typeof l.label === 'string')
  if (labels.length) out.labels = labels.map((l) => ({ date: l.date, label: l.label.slice(0, LABEL_MAX) }))
  return out
}

/** A row's label typed by hand (null: automatic). Typing the automatic label back clears it. */
export function withLabel(cp: BookChapterPage | null | undefined, date: string, label: string | null, defaultLabel: string): BookChapterPage {
  const rest = (cp?.labels ?? []).filter((l) => l.date !== date)
  const keep = label !== null && label !== defaultLabel
  return withChapter(cp, { labels: keep ? [...rest, { date, label }] : rest })
}

/** A day as the list prints it: "Sat, July 12". */
export function rowDate(date: string): string {
  return format(parse(date, 'yyyy-MM-dd', new Date()), 'EEE, MMMM d')
}

/**
 * The rows of the chapter page at `pages[at]`: the printed pages after it up to
 * the next chapter page or chapter divider (a trip opener does not end it),
 * one row per day in book order; an undated page with a title is a row of its
 * own; an undated page with no title is not listed.
 */
export function chapterRows(pages: BookPage[], at: number, viewById: Map<string, ItemView>, cp: BookChapterPage | null | undefined): ChapterRow[] {
  const labels = new Map((cp?.labels ?? []).map((l) => [l.date, l.label]))
  const rows: ChapterRow[] = []
  const byKey = new Map<string, ChapterRow>()
  for (let k = at + 1; k < pages.length; k++) {
    const p = pages[k]
    if (p.chapterPage || (p.kind === 'chapter' && p.itemIds.length > 0)) break
    for (const id of p.itemIds) {
      const v = viewById.get(id)
      if (!v) continue
      const date = v.entry.entry_date || null
      const title = v.custom ? cleanText(v.item.custom_title) : cleanText(v.heading.title)
      const key = date ?? (title ? `item:${id}` : null)
      if (!key) continue
      let row = byKey.get(key)
      if (!row) {
        row = { key, date, label: '', defaultLabel: title, own: false, photo: null, itemIds: [], pageNo: p.number }
        byKey.set(key, row)
        rows.push(row)
      }
      if (!row.itemIds.includes(id)) row.itemIds.push(id)
      if (!row.defaultLabel && title) row.defaultLabel = title
      if (!row.photo) {
        const mine = new Set(v.photos.map((x) => x.photo.id))
        row.photo = p.photos.find((x) => mine.has(x.photo.id)) ?? null
      }
    }
  }
  for (const row of rows) {
    const typed = row.date ? labels.get(row.date) : undefined
    row.own = typed !== undefined
    row.label = typed ?? row.defaultLabel
  }
  return rows
}

/** The dates the rows cover, as a subtitle: "July 1 to 12, 2026"; '' with no dated row. */
export function rowsSubtitle(rows: ChapterRow[]): string {
  const dates = rows.map((r) => r.date).filter((d): d is string => !!d).sort()
  return dates.length ? dateRangeLabel(dates[0], dates[dates.length - 1]) : ''
}

/** What a chapter page prints, from its item and the rows after it. */
export function chapterView(item: BookItem, rows: ChapterRow[]): ChapterPageView {
  const cp = item.chapter_page ?? {}
  const autoSubtitle = rowsSubtitle(rows)
  const ownSubtitle = cp.subtitle != null
  const thumbsAuto = typeof cp.thumbs !== 'boolean'
  return {
    itemId: item.id,
    title: cleanText(item.custom_title),
    subtitle: ownSubtitle ? cleanText(cp.subtitle) : autoSubtitle,
    autoSubtitle,
    ownSubtitle,
    intro: introText(item.custom_body),
    list: cp.list !== 'off',
    thumbs: thumbsAuto ? rows.length <= THUMBS_AUTO_ROWS : !!cp.thumbs,
    thumbsAuto,
    rows,
  }
}

/** Fills in every chapter page's view once the book is laid out (paginate()). Pages are mutated in place. */
export function fillChapterPages(pages: BookPage[], viewById: Map<string, ItemView>): void {
  pages.forEach((p, k) => {
    if (!p.chapterPage) return
    const v = viewById.get(p.chapterPage.itemId)
    if (!v) return
    p.chapterPage = chapterView(v.item, chapterRows(pages, k, viewById, v.item.chapter_page))
  })
}

// ── Geometry ─────────────────────────────────────────────────────────────────

/**
 * Where everything sits on a chapter page, px on the 672 px page. The page
 * keeps the opener's 52 px margins on every side (well inside the 0.25 in safe
 * line and the 0.5 in binding line under every Edge safety mode), so nothing
 * moves with Edge safety; only the sprigs do, under Strict (decorAt()).
 */
export const CHAPTER = {
  pad: 52,
  width: 568,
  bottom: 620,
  label: 21,
  subtitle: 28,
  /** The title's largest size: the opener's 118 px, or 96 px when an intro or the list shares the page. */
  titleMax: 118,
  titleBusy: 96,
  introSize: 15,
  introLine: 22,
  introLines: 6,
  /** Characters a line of the intro holds, a little under what Lora 15 px sets across 568 px, so it never runs over. */
  introChars: 70,
  listHead: 26,
  rowDates: 30,
  rowThumbs: 54,
  /** Thumbnails: 44 px (0.46 in) squares, small but clearly visible; the 1.5 in rule is for page photos only. */
  thumb: 44,
  colGap: 28,
} as const

export interface ChapterGeometry {
  title: ScriptFit
  titleHeight: number
  subtitleGap: number
  photoHeight: number
  introLines: number
  /** Top of the list's heading. */
  listTop: number
  rowHeight: number
  columns: 1 | 2
  perColumn: number
  /** Rows printed, in order. */
  shown: number
  /** Rows left for "and N more days". */
  more: number
}

/** Lines the intro takes, by words, at CHAPTER.introChars a line, up to introLines. */
export function introLineCount(text: string): number {
  let lines = 0
  for (const para of text.split('\n')) {
    if (!para.trim()) continue
    let n = 1
    let len = 0
    for (const w of para.split(/\s+/)) {
      if (len && len + 1 + w.length > CHAPTER.introChars) {
        n++
        len = w.length
      } else len += (len ? 1 : 0) + w.length
    }
    lines += n
  }
  return Math.min(CHAPTER.introLines, lines)
}

/** The page's geometry: the title's size, the photo, the intro and how many rows fit (one or two columns). */
export function chapterGeometry(cp: ChapterPageView, hasPhoto: boolean): ChapterGeometry {
  const rows = cp.list ? cp.rows.length : 0
  const busy = rows > 0 || !!cp.intro
  const title = fitScript(cp.title, busy ? CHAPTER.titleBusy : CHAPTER.titleMax, CHAPTER.width)
  const titleHeight = Math.ceil(title.lines.length * title.size * 1.05)
  const subtitleGap = busy ? 18 : 26
  let y = CHAPTER.pad + CHAPTER.label + titleHeight + CHAPTER.subtitle + subtitleGap
  const photoHeight = !hasPhoto ? 0 : rows > 0 ? 150 : cp.intro ? 220 : 340
  if (photoHeight) y += photoHeight + 18
  const introLines = cp.intro ? introLineCount(cp.intro) : 0
  if (introLines) y += introLines * CHAPTER.introLine + 16
  const listTop = y
  const rowHeight = cp.thumbs ? CHAPTER.rowThumbs : CHAPTER.rowDates
  const room = Math.max(0, CHAPTER.bottom - listTop - CHAPTER.listHead)
  const perColumn = Math.floor(room / rowHeight)
  if (rows === 0) return { title, titleHeight, subtitleGap, photoHeight, introLines, listTop, rowHeight, columns: 1, perColumn, shown: 0, more: 0 }
  const columns: 1 | 2 = rows > perColumn ? 2 : 1
  const capacity = perColumn * columns
  // The last place says "and N more days" when the rows do not all fit.
  const shown = rows <= capacity ? rows : Math.max(0, capacity - 1)
  return { title, titleHeight, subtitleGap, photoHeight, introLines, listTop, rowHeight, columns, perColumn, shown, more: rows - shown }
}

/** "and 3 more days" (or "and 1 more day"). */
export function moreLine(n: number): string {
  return `and ${n} more ${n === 1 ? 'day' : 'days'}`
}

// ── Versions ─────────────────────────────────────────────────────────────────

/**
 * The chapter pages that have nothing after them in a version: each chapter
 * page's chapter is the items after it in book order up to the next chapter
 * page or divider. `printed` says whether an item prints in the version;
 * `master` whether it prints in the master. A chapter page drops out when its
 * chapter printed something in the master and prints nothing here.
 */
export function emptyChapters(
  items: Pick<BookItem, 'id' | 'kind' | 'custom_style' | 'chapter_page'>[],
  printed: (id: string) => boolean,
  master: (id: string) => boolean,
): Set<string> {
  const out = new Set<string>()
  items.forEach((it, k) => {
    if (!isChapterPage(it) || !printed(it.id)) return
    let here = false
    let there = false
    for (let j = k + 1; j < items.length; j++) {
      const next = items[j]
      if (next.kind === 'custom' && next.custom_style === 'chapter' && master(next.id)) break
      if (printed(next.id)) here = true
      if (master(next.id)) there = true
    }
    if (there && !here) out.add(it.id)
  })
  return out
}
