import type { Book, BookAudience, BookItem, BookItemAudienceText, BookLeftOut, BookPageBreak } from '../types'
import type { ItemSectionView, ItemView } from './model'
import type { BookPage } from './paginate'
import type { BookItemPatch } from './itemWrites'
import { bookWording } from './cover'
import { makeBreak, reanchorBreaks, resolveBreak, setSegCaption } from './breaks'
import { setDateLine, setTitle } from './heading'
import { withPhotoCaption } from './captions'
import { sectionRich, tokensText, visibleTokens, type Seg, type Token } from './text'
import { saveCopy, tokensToHtml } from './textCopy'
import { inLeftOut } from './leftOutRanges'

/**
 * Proofread (Batch C item 14): finds words the spelling dictionary does not
 * know in everything the book prints, and works out the book-only change
 * that fixes one. Pure functions only: the screen (src/views/BookProofread.tsx)
 * loads the dictionary and saves. A fix only ever changes book_items (the
 * section's book-only text copy, a custom page's own text, heading
 * overrides, captions) or book_books (the printed wording); text that comes
 * from the journal itself (trip names, milestones, tags) is listed read only.
 * Spelling only: no grammar.
 */

/** The spelling dictionary, as Proofread uses it (nspell, in src/book/spellDict.ts). */
export interface Speller {
  correct(word: string): boolean
  suggest(word: string): string[]
}

/** The household's own words ("Add to dictionary") and this book's ignored ones, lowercase. */
export interface WordLists {
  household: Set<string>
  ignored: Set<string>
}

// ── Words ────────────────────────────────────────────────────────────────────

/** A run of letters, with inner apostrophes (don't, Remy's). Hyphens and slashes split words. */
const WORD_RE = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu

export interface WordAt {
  word: string
  start: number
  end: number
}

/**
 * The words to check in a text, with where each sits. Left out: single
 * letters, letters next to a digit (3rd, 80s, 2pm) and anything in a web or
 * email address.
 */
export function wordsIn(text: string): WordAt[] {
  const out: WordAt[] = []
  for (const m of text.matchAll(WORD_RE)) {
    const start = m.index ?? 0
    const end = start + m[0].length
    if (m[0].length < 2) continue
    if (/\d/.test(text[start - 1] ?? '') || /\d/.test(text[end] ?? '')) continue
    let a = start
    let b = end
    while (a > 0 && !/\s/.test(text[a - 1])) a--
    while (b < text.length && !/\s/.test(text[b])) b++
    if (/@|:\/\/|^\W*www\./i.test(text.slice(a, b))) continue
    out.push({ word: m[0], start, end })
  }
  return out
}

const straight = (w: string) => w.replace(/’/g, "'")
const plain = (w: string) => w.normalize('NFD').replace(/\p{M}/gu, '')

/** Whether a word is spelled right: the household's words, this book's ignored ones, then the dictionary. */
export function makeChecker(speller: Speller, lists: WordLists): (word: string) => boolean {
  const cache = new Map<string, boolean>()
  const inLists = (lower: string) => lists.household.has(lower) || lists.ignored.has(lower)
  return (word: string) => {
    const hit = cache.get(word)
    if (hit !== undefined) return hit
    const w = straight(word)
    const lower = w.toLowerCase()
    const base = lower.endsWith("'s") ? w.slice(0, -2) : null
    const ok =
      inLists(lower) ||
      (!!base && inLists(base.toLowerCase())) ||
      speller.correct(w) ||
      (!!base && speller.correct(base)) ||
      // café, naïve: the dictionary has them without the accents.
      (plain(w) !== w && speller.correct(plain(w)))
    cache.set(word, ok)
    return ok
  }
}

/** Edit distance with swapped neighbours (teh, the) counted as 0.6 of a change: the closest slip. */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 0.6)
    }
  }
  return d[a.length][b.length]
}

/** A suggestion written the way the word was: Capitalized or ALL CAPS. */
export function matchCase(original: string, s: string): string {
  if (original.length > 1 && original === original.toUpperCase()) return s.toUpperCase()
  if (original[0] === original[0].toUpperCase() && original[0] !== original[0].toLowerCase()) return s[0].toUpperCase() + s.slice(1)
  return s
}

/** True when every letter of `a` appears in `b` in order (b only adds letters: lov, love). */
function onlyAdds(a: string, b: string): boolean {
  let i = 0
  for (const ch of b) if (ch === a[i]) i++
  return i === a.length && b.length > a.length
}

/**
 * Up to `max` suggestions, closest first: the dictionary's, plus the
 * household's own words (names) within one or two changes. Among equally
 * close ones, a word that only adds a missing letter comes first (the most
 * common slip), and one that keeps the first letter before one that does not.
 */
export function suggestFor(word: string, speller: Speller, household: Iterable<string>, max = 5): string[] {
  const w = straight(word)
  const lower = w.toLowerCase()
  const found = new Map<string, number>()
  const add = (s: string, order: number) => {
    const key = s.toLowerCase()
    if (key === lower || !s) return
    const closeness =
      editDistance(lower, key) -
      (onlyAdds(lower, key) ? 0.25 : 0) +
      (lower[0] !== key[0] ? 0.1 : 0) +
      // peachs: peaches before peach's.
      (key.includes("'") && !lower.includes("'") ? 0.05 : 0)
    const score = closeness * 1000 + order
    const prev = [...found.keys()].find((k) => k.toLowerCase() === key)
    if (prev !== undefined) {
      if ((found.get(prev) ?? Infinity) <= score) return
      found.delete(prev)
    }
    found.set(s, score)
  }
  speller.suggest(w).forEach((s, i) => add(matchCase(w, s), i))
  const limit = lower.length >= 4 ? 2 : 1
  // The household's names come first among equally close suggestions (Remmy: Remy before rummy).
  for (const h of household) if (Math.abs(h.length - lower.length) <= limit && editDistance(lower, h) <= limit) add(matchCase(w, h), -1)
  return [...found.entries()].sort((a, b) => a[1] - b[1]).slice(0, max).map(([s]) => s)
}

// ── What prints ──────────────────────────────────────────────────────────────

/** The printed wording a fix can change in book settings. */
export type BookField = 'title' | 'subtitle' | 'byline' | 'dateLine' | 'dedication' | 'backQuote'

/** One piece of printed text and where it is stored. */
export type ProofSource =
  /** A journal entry's author section, as the book prints it (its book-only copy when there is one). */
  | { kind: 'text'; itemId: string; sectionId: string }
  /** A custom page's own text (custom_body). */
  | { kind: 'body'; itemId: string; sectionId: string }
  /** A journal entry's book-only title (heading_title, 045). */
  | { kind: 'title'; itemId: string }
  /** A journal entry's book-only date line (heading_date, 045). */
  | { kind: 'date-line'; itemId: string }
  | { kind: 'custom-title'; itemId: string }
  /** caption_override (segment 0) or seg_captions (later segments, 044). */
  | { kind: 'page-caption'; itemId: string; seg: number }
  /** A photo's own caption on its slot in photo_ids. */
  | { kind: 'photo-caption'; itemId: string; photoId: string }
  | { kind: 'book'; field: BookField }
  /** Printed from the journal (a trip's name, a milestone, a tag): listed, never changed here. */
  | { kind: 'journal'; itemId: string | null; what: 'trip' | 'milestone' | 'tag' }

export interface ProofPlace {
  key: string
  source: ProofSource
  label: string
  text: string
  readOnly: boolean
  /** Spans of `text` on pages left out of the book (050): they print nowhere, so their words are not checked. */
  skip?: [number, number][]
}

export interface ProofIssue {
  key: string
  placeKey: string
  word: string
  start: number
  end: number
  /** Which occurrence of this exact word in its place (to find it again after other edits). */
  nth: number
  before: string
  after: string
}

export interface ProofGroup {
  key: string
  /** The book item it belongs to; null for the book's wording and trip names. */
  itemId: string | null
  title: string
  subtitle: string
  /** Some section prints a book-only copy ("Edited for book"). */
  edited: boolean
  places: ProofPlace[]
  issues: ProofIssue[]
}

const BOOK_LABELS: Record<BookField, string> = {
  title: 'Cover title',
  subtitle: 'Subtitle',
  byline: 'Byline',
  dateLine: 'Date line on the cover',
  dedication: 'Dedication',
  backQuote: 'Back cover quote',
}

/** The printed book wording for a field ('' when it prints nothing or is made from the dates). */
export function bookFieldText(book: Book, field: BookField): string {
  const w = bookWording(book)
  switch (field) {
    case 'title':
      return w.title
    case 'subtitle':
      return w.subtitle
    case 'byline':
      return w.byline
    case 'dateLine':
      // Made from the book's dates unless typed in.
      return book.cover_date_line == null ? '' : w.dateLine
    case 'dedication':
      return w.dedication
    case 'backQuote':
      return (book.cover_choice?.back_quote ?? '').trim()
  }
}

/** The text a place holds now, read from the item and its view the way the book prints it. */
export function sourceText(source: ProofSource, book: Book, view: ItemView | undefined): string | null {
  if (source.kind === 'book') return bookFieldText(book, source.field)
  if (source.kind === 'journal' || !view) return null
  const item = view.item
  switch (source.kind) {
    case 'text':
    case 'body': {
      const sv = view.sections.find((s) => s.section.id === source.sectionId)
      return sv ? tokensText(sv.tokens) : null
    }
    case 'title':
      return item.heading_title
    case 'date-line':
      return item.heading_date
    case 'custom-title':
      return item.custom_title
    case 'page-caption':
      return source.seg === 0 ? item.caption_override : (item.seg_captions ?? []).find((c) => c.seg === source.seg)?.caption ?? null
    case 'photo-caption':
      return item.photo_ids.find((s) => s.photo_id === source.photoId)?.caption ?? null
  }
}

const dayLabel = (date: string) => {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return ''
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  return `${months[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`
}

/**
 * Every place the book prints words, grouped: the book's wording, trip
 * names, then each included item in book order. Places hold the text as it
 * prints now: a section's active text with hidden passages left out, a
 * journal entry's title and date line overrides, captions per segment and
 * per photo, custom titles and text.
 */
export function proofPlaces(book: Book, views: ItemView[], pages: BookPage[] | null): ProofGroup[] {
  const groups: ProofGroup[] = []
  const place = (g: ProofGroup, source: ProofSource, label: string, text: string | null | undefined, readOnly = false, skip?: [number, number][]) => {
    if (!text || !text.trim()) return
    g.places.push({ key: `${g.key}|${g.places.length}|${label}`, source, label, text, readOnly, ...(skip?.length ? { skip } : {}) })
  }

  const wording: ProofGroup = { key: 'book', itemId: null, title: 'Cover and opening pages', subtitle: 'Book settings', edited: false, places: [], issues: [] }
  for (const field of Object.keys(BOOK_LABELS) as BookField[]) place(wording, { kind: 'book', field }, BOOK_LABELS[field], bookFieldText(book, field))
  groups.push(wording)

  const trips: ProofGroup = { key: 'trips', itemId: null, title: 'Trip chapters', subtitle: 'From the journal', edited: false, places: [], issues: [] }
  const seenTrips = new Set<string>()
  for (const p of pages ?? []) {
    if (p.kind !== 'chapter' || !p.trip || seenTrips.has(p.trip.id)) continue
    seenTrips.add(p.trip.id)
    place(trips, { kind: 'journal', itemId: null, what: 'trip' }, 'Trip name (from the journal)', p.trip.title, true)
  }
  if (trips.places.length) groups.push(trips)

  // Tag rows ("Ate ...") print on some layouts only: read them off the pages.
  const factsByItem = new Map<string, Map<string, string>>()
  for (const p of pages ?? []) {
    const id = p.itemIds[0]
    if (!id || !p.facts?.length) continue
    const m = factsByItem.get(id) ?? new Map<string, string>()
    for (const f of p.facts) m.set(`${f.label}|${f.value}`, f.label)
    factsByItem.set(id, m)
  }

  for (const v of views) {
    if (!v.item.included) continue
    const item = v.item
    const chapter = v.custom && item.custom_style === 'chapter'
    const g: ProofGroup = {
      key: item.id,
      itemId: item.id,
      title: v.custom
        ? item.custom_title?.trim() || (chapter ? 'Chapter divider' : 'Custom page')
        : v.heading.title ?? dayLabel(v.entry.entry_date),
      subtitle: v.custom ? `${chapter ? 'Chapter divider' : 'Custom page'}${item.custom_date ? `, ${dayLabel(item.custom_date)}` : ''}` : dayLabel(v.entry.entry_date),
      edited: v.edited,
      places: [],
      issues: [],
    }
    if (v.custom) {
      place(g, { kind: 'custom-title', itemId: item.id }, 'Title', item.custom_title)
    } else {
      place(g, { kind: 'title', itemId: item.id }, 'Title (book only)', item.heading_title)
      if (!item.heading_hide_date) place(g, { kind: 'date-line', itemId: item.id }, 'Date line (book only)', item.heading_date)
    }
    v.sections.forEach((sv, sec) => {
      const label = v.custom ? 'Page text' : `${sv.name ? `${sv.name}'s text` : 'Text'}${sv.copy ? ' (edited for book)' : ''}`
      place(g, { kind: v.custom ? 'body' : 'text', itemId: item.id, sectionId: sv.section.id }, label, tokensText(sv.tokens), false, leftOutSpans(v, sec, sv.tokens))
    })
    // What prints of this item (050: pages left out print nothing); null before the book is laid out.
    // Only for an item with pages left out, and once the book is laid out.
    const hasLeftOut = v.leftOut.applied.length > 0 || item.photo_ids.some((s) => s.out && !s.off)
    // A day on a combined page (051): its photos there print no caption, and its other photos may be left off.
    const combinedDay = !!pages?.some((p) => p.layout === 'combined-days' && p.itemIds.includes(item.id))
    const mine = pages && (hasLeftOut || combinedDay) ? pages.filter((p) => p.itemIds.includes(item.id)) : null
    const printedPhotos = mine ? new Set(mine.filter((p) => p.layout !== 'combined-days').flatMap((p) => p.photoIds)) : null
    if (!chapter) {
      // Segment captions print only for segments in force (a lost break's caption does not), and not when every page of the part is left out.
      for (const sg of v.segments) {
        if (mine && !mine.some((p) => (p.seg ?? 0) === sg.seg)) continue
        const text = sg.seg === 0 ? item.caption_override : (item.seg_captions ?? []).find((c) => c.seg === sg.seg)?.caption
        place(g, { kind: 'page-caption', itemId: item.id, seg: sg.seg }, sg.seg === 0 ? 'Page caption' : `Page caption: part ${sg.seg + 1}`, text)
      }
    }
    // A chapter divider prints only its first photo; a photo only on a left-out page (050) prints nowhere.
    const photos = (chapter ? v.photos.slice(0, 1) : v.photos).filter((p) => !printedPhotos || printedPhotos.has(p.photo.id))
    photos.forEach(({ slot }, i) => place(g, { kind: 'photo-caption', itemId: item.id, photoId: slot.photo_id }, `Caption on photo ${i + 1}`, slot.caption))
    if (v.milestone) place(g, { kind: 'journal', itemId: item.id, what: 'milestone' }, 'Milestone (from the journal)', v.milestone.title, true)
    for (const [key, label] of factsByItem.get(item.id) ?? []) {
      place(g, { kind: 'journal', itemId: item.id, what: 'tag' }, `${label} (from the journal's tags)`, key.slice(label.length + 1), true)
    }
    groups.push(g)
  }
  return groups
}

/** Finds the unknown words in every place. Groups with none are left out. */
export function proofread(groups: ProofGroup[], known: (word: string) => boolean): ProofGroup[] {
  const out: ProofGroup[] = []
  for (const g of groups) {
    const issues: ProofIssue[] = []
    for (const p of g.places) {
      const seen = new Map<string, number>()
      for (const w of wordsIn(p.text)) {
        const nth = seen.get(w.word) ?? 0
        seen.set(w.word, nth + 1)
        if (known(w.word) || p.skip?.some(([a, b]) => w.start >= a && w.start < b)) continue
        issues.push({
          key: `${p.key}|${w.start}`,
          placeKey: p.key,
          word: w.word,
          start: w.start,
          end: w.end,
          nth,
          before: contextBefore(p.text, w.start),
          after: contextAfter(p.text, w.end),
        })
      }
    }
    if (issues.length) out.push({ ...g, issues })
  }
  return out
}

function contextBefore(text: string, start: number): string {
  const s = text.slice(Math.max(0, start - 40), start).replace(/\s+/g, ' ')
  return start > 40 ? `...${s.replace(/^\S*\s/, '')}` : s
}

function contextAfter(text: string, end: number): string {
  const s = text.slice(end, end + 40).replace(/\s+/g, ' ')
  return end + 40 < text.length ? `${s.replace(/\s\S*$/, '')}...` : s
}

// ── Fixing ───────────────────────────────────────────────────────────────────

/** Where the issue's word is in the text now: at its place, else its nth occurrence; null when gone. */
export function locate(text: string, issue: Pick<ProofIssue, 'word' | 'start' | 'end' | 'nth'>): { start: number; end: number } | null {
  const words = wordsIn(text)
  const exact = words.find((w) => w.start === issue.start && w.word === issue.word)
  if (exact) return exact
  const same = words.filter((w) => w.word === issue.word)
  return same[issue.nth] ?? same[0] ?? null
}

const tokenText = (t: Token) => t.segs.map((s) => s.t).join('')

/** The segments of a word with [from, to) replaced; the new letters take the first replaced letter's marks. */
function replaceInSegs(segs: Seg[], from: number, to: number, repl: string): Seg[] {
  const chars: { ch: string; m: number }[] = []
  // UTF-16 units, the same units as the offsets (surrogate pairs are cut and joined back whole).
  for (const s of segs) for (let i = 0; i < s.t.length; i++) chars.push({ ch: s.t[i], m: s.m })
  const mark = chars[from]?.m ?? chars[from - 1]?.m ?? 0
  const next = [...chars.slice(0, from), ...repl.split('').map((ch) => ({ ch, m: mark })), ...chars.slice(to)]
  const out: Seg[] = []
  for (const c of next) {
    const last = out[out.length - 1]
    if (last && last.m === c.m) last.t += c.ch
    else out.push({ t: c.ch, m: c.m })
  }
  return out
}

/**
 * A section's words with one replacement, as the p/br/strong/em HTML the
 * book stores, plus what is needed to move its page breaks: which word
 * changed and how many words the replacement added (alot, a lot).
 * Null when the range is not inside one word.
 */
export function replaceInTokens(tokens: Token[], start: number, end: number, repl: string): { html: string; index: number; added: number } | null {
  let pos = 0
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const len = tokenText(t).length
    if (start >= pos && end <= pos + len) {
      const next = tokens.map((x, k) => (k === i ? { ...x, segs: replaceInSegs(x.segs, start - pos, end - pos, repl) } : x))
      return { html: tokensToHtml(next), index: i, added: repl.trim().split(/\s+/).length - 1 }
    }
    pos += len + (i === tokens.length - 1 ? 0 : t.ws.length)
  }
  return null
}

/**
 * The section's page breaks after one word changed: each break stays before
 * the same word (found by word position, not by its snippet, so a fix next
 * to a break never loses it). A break that cannot be placed that way falls
 * back to reanchorBreaks().
 */
export function breaksAfterFix(
  breaks: BookPageBreak[],
  sectionId: string,
  oldText: string,
  oldTokens: Token[],
  newHtml: string,
  index: number,
  added: number,
): BookPageBreak[] {
  const rich = sectionRich(newHtml)
  const newTokens = visibleTokens(rich, [])
  if (newTokens.length !== oldTokens.length + added) return reanchorBreaks(breaks, sectionId, rich.text)
  return breaks.map((b) => {
    if (b.section_id !== sectionId) return b
    const at = resolveBreak(b, oldText)
    const k = at === null ? -1 : oldTokens.findIndex((t) => t.at === at)
    if (k < 0) return reanchorBreaks([b], sectionId, rich.text)[0]
    const moved = newTokens[k > index ? k + added : k]
    return moved?.at === undefined ? b : makeBreak(sectionId, rich.text, moved.at)
  })
}

/** Left-out ranges (050) after one word changed: each end in the section stays before the same word, as page breaks do. */
export function leftOutAfterFix(
  list: BookLeftOut[],
  sectionId: string,
  oldText: string,
  oldTokens: Token[],
  newHtml: string,
  index: number,
  added: number,
): BookLeftOut[] {
  const end = (a: BookPageBreak | null) => (a && a.section_id === sectionId ? breaksAfterFix([a], sectionId, oldText, oldTokens, newHtml, index, added)[0] : a)
  return list.map((r) => ({ from: end(r.from), to: end(r.to) }))
}

/** Spans of a section's printed text (tokensText(tokens)) that are on left-out pages (050). */
function leftOutSpans(v: ItemView, sec: number, tokens: Token[]): [number, number][] {
  if (v.leftOut.applied.length === 0) return []
  const out: [number, number][] = []
  let pos = 0
  tokens.forEach((t, i) => {
    const len = t.segs.reduce((n, s) => n + s.t.length, 0) + (i === tokens.length - 1 ? 0 : t.ws.length)
    if (inLeftOut(v.leftOut, { sec, offset: t.at ?? 0 })) {
      const last = out[out.length - 1]
      if (last && last[1] === pos) last[1] = pos + len
      else out.push([pos, pos + len])
    }
    pos += len
  })
  return out
}

export type FixResult =
  | { target: 'item'; itemId: string; patch: BookItemPatch }
  | { target: 'book'; patch: Partial<Pick<Book, 'cover_title' | 'subtitle' | 'byline' | 'cover_date_line' | 'dedication' | 'cover_choice'>> }
  | { target: 'none'; reason: string }

const BOOK_COLUMNS: Record<Exclude<BookField, 'backQuote'>, 'cover_title' | 'subtitle' | 'byline' | 'cover_date_line' | 'dedication'> = {
  title: 'cover_title',
  subtitle: 'subtitle',
  byline: 'byline',
  dateLine: 'cover_date_line',
  dedication: 'dedication',
}

/**
 * The book-only change that puts `repl` in place of the issue's word, read
 * from the item and view as they are now. A journal entry's text gets its
 * book-only copy (made now when there is none, "Edited for book"); a custom
 * page its own text; titles, date lines and captions their own fields; the
 * book's wording its settings. Never a journal table.
 */
export function fixFor(
  source: ProofSource,
  issue: Pick<ProofIssue, 'word' | 'start' | 'end' | 'nth'>,
  repl: string,
  ctx: { book: Book; view: ItemView | undefined; userId: string | null; now: string },
): FixResult {
  const { book, view } = ctx
  if (source.kind === 'journal') return { target: 'none', reason: 'This prints from the journal. Change it there.' }
  const text = sourceText(source, book, view)
  const at = text == null ? null : locate(text, issue)
  if (text == null || !at) return { target: 'none', reason: 'This word is no longer there.' }
  const replaced = text.slice(0, at.start) + repl + text.slice(at.end)

  if (source.kind === 'book') {
    if (source.field === 'backQuote') return { target: 'book', patch: { cover_choice: { ...(book.cover_choice ?? {}), back_quote: replaced } } }
    return { target: 'book', patch: { [BOOK_COLUMNS[source.field]]: replaced } }
  }
  const item = view!.item
  const id = item.id
  switch (source.kind) {
    case 'text':
    case 'body': {
      const sv = view!.sections.find((s) => s.section.id === source.sectionId) as ItemSectionView
      const done = replaceInTokens(sv.tokens, at.start, at.end, repl)
      if (!done) return { target: 'none', reason: 'This word could not be changed here. Open the page to edit it.' }
      const page_breaks = breaksAfterFix(item.page_breaks ?? [], sv.section.id, sv.text, sv.tokens, done.html, done.index, done.added)
      // Left-out pages (050) keep their words too.
      const left = item.left_out?.length ? { left_out: leftOutAfterFix(item.left_out, sv.section.id, sv.text, sv.tokens, done.html, done.index, done.added) } : {}
      if (source.kind === 'body') return { target: 'item', itemId: id, patch: { custom_body: done.html, page_breaks, ...left } }
      const copy = saveCopy({ hidden_text: item.hidden_text ?? [], text_copy: item.text_copy ?? [] }, sv.section.id, done.html, sv.journalText, ctx.userId, ctx.now)
      return { target: 'item', itemId: id, patch: { text_copy: copy.text_copy, page_breaks, ...left } }
    }
    case 'title':
    case 'date-line': {
      const f = (source.kind === 'title' ? setTitle : setDateLine)(headingFields(item), replaced, view!.entry.entry_date)
      return { target: 'item', itemId: id, patch: f }
    }
    case 'custom-title':
      return { target: 'item', itemId: id, patch: { custom_title: replaced } }
    case 'page-caption':
      return source.seg === 0
        ? { target: 'item', itemId: id, patch: { caption_override: replaced } }
        : { target: 'item', itemId: id, patch: { seg_captions: setSegCaption(item.seg_captions ?? [], source.seg, replaced) } }
    case 'photo-caption':
      return {
        target: 'item',
        itemId: id,
        patch: { photo_ids: item.photo_ids.map((s) => (s.photo_id === source.photoId ? withPhotoCaption(s, replaced) : s)) },
      }
  }
}

const headingFields = (item: BookItem) => ({
  heading_title: item.heading_title,
  heading_date: item.heading_date,
  heading_hide_date: item.heading_hide_date,
  heading_source_hash: item.heading_source_hash,
})

/** A fix while proofreading a version (Stage 4): also an audience's own wording, or its own text for a custom page (054). */
export type VersionFixResult =
  | FixResult
  | { target: 'audience'; audienceId: string; patch: Partial<Record<(typeof BOOK_COLUMNS)[keyof typeof BOOK_COLUMNS], string>> }
  | { target: 'item-text'; audienceId: string; itemId: string; next: { custom_title: string | null; custom_body: string | null } }

/**
 * The change a fix makes while proofreading a version of the book. Text the
 * version has of its own (an audience's cover wording or dedication, its own
 * title or text for a custom page) is changed there; everything else is the
 * master's and is changed in the master, read from the master's book and item
 * (so a version's hidden photos or cover choices never go into the master).
 */
export function versionFix(
  source: ProofSource,
  issue: Pick<ProofIssue, 'word' | 'start' | 'end' | 'nth'>,
  repl: string,
  ctx: {
    master: Book
    version: Book
    masterView: ItemView | undefined
    versionView: ItemView | undefined
    audience: BookAudience | null
    text: BookItemAudienceText | null
    userId: string | null
    now: string
  },
): VersionFixResult {
  const base = { userId: ctx.userId, now: ctx.now }
  if (source.kind === 'book') {
    const col = source.field === 'backQuote' ? null : BOOK_COLUMNS[source.field]
    if (col && ctx.audience && ctx.audience[col] != null) {
      const r = fixFor(source, issue, repl, { ...base, book: ctx.version, view: undefined })
      return r.target === 'book' ? { target: 'audience', audienceId: ctx.audience.id, patch: r.patch as Record<string, string> } : r
    }
    return fixFor(source, issue, repl, { ...base, book: ctx.master, view: undefined })
  }
  if ((source.kind === 'custom-title' || source.kind === 'body') && ctx.audience && ctx.text) {
    const own = source.kind === 'custom-title' ? ctx.text.custom_title : ctx.text.custom_body
    if (own != null) {
      const r = fixFor(source, issue, repl, { ...base, book: ctx.version, view: ctx.versionView })
      if (r.target !== 'item') return r
      const next = { custom_title: ctx.text.custom_title, custom_body: ctx.text.custom_body }
      if (source.kind === 'custom-title') next.custom_title = (r.patch.custom_title as string | undefined) ?? own
      else next.custom_body = (r.patch.custom_body as string | undefined) ?? own
      return { target: 'item-text', audienceId: ctx.audience.id, itemId: source.itemId, next }
    }
  }
  return fixFor(source, issue, repl, { ...base, book: ctx.master, view: ctx.masterView })
}

/** The item's values for the columns a patch changes (to undo it). */
export function undoPatch(item: BookItem, patch: BookItemPatch): BookItemPatch {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(patch)) out[k] = (item as unknown as Record<string, unknown>)[k] ?? null
  return out as BookItemPatch
}
