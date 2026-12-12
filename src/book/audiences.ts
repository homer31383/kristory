import { format, parse } from 'date-fns'
import type { BookAudience, BookItemAudience, BookItemAudienceText, BookPhotoAudience } from '../types'
import { BOOK_PHOTO_PREFIX, bookPhotoKey, isBookPhotoId } from './model'

/**
 * Audiences and photo tags (053, Stage 3): the rules, with no reads or
 * writes. A book has audiences; a photo carries tags for none or some of
 * them (none: Everyone), once per book whatever the pages it prints on; a
 * page or custom page (a book item) can be kept for some audiences only.
 * Stage 4 builds each audience's version from these; nothing here changes
 * what prints.
 */

/** The 8 colours an audience can have, in the order new audiences take them. */
export const AUDIENCE_COLORS = ['#D4708F', '#2E86AB', '#3BA272', '#E08E2B', '#8E5BB5', '#C0392B', '#8C6D46', '#4B5563'] as const

export const AUDIENCE_NAME_MAX = 60

/** A name as stored: spaces trimmed and runs of spaces made one, at most 60 characters. */
export function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, AUDIENCE_NAME_MAX)
}

/** Whether another audience of the book already has this name (case is ignored). */
export function nameTaken(audiences: BookAudience[], name: string, exceptId: string | null = null): boolean {
  const n = cleanName(name).toLowerCase()
  return audiences.some((a) => a.id !== exceptId && cleanName(a.name).toLowerCase() === n)
}

/** Why a name cannot be used, or null. */
export function nameProblem(audiences: BookAudience[], name: string, exceptId: string | null = null): string | null {
  if (!cleanName(name)) return 'Give it a name.'
  if (cleanName(name).toLowerCase() === 'everyone') return 'Everyone is every version already. Pick another name.'
  if (nameTaken(audiences, name, exceptId)) return 'This book already has an audience with that name.'
  return null
}

/** The audiences in their order (sort_order, then when they were made). */
export function sortAudiences(list: BookAudience[]): BookAudience[] {
  return [...list].sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name))
}

/** The colour a new audience gets: the first one no audience has, else round the palette again. */
export function nextColor(list: BookAudience[]): string {
  const used = new Set(list.map((a) => a.color.toUpperCase()))
  return AUDIENCE_COLORS.find((c) => !used.has(c.toUpperCase())) ?? AUDIENCE_COLORS[list.length % AUDIENCE_COLORS.length]
}

/** The sort_order a new audience gets: after the last. */
export function nextSortOrder(list: BookAudience[]): number {
  return list.reduce((m, a) => Math.max(m, a.sort_order + 1), 0)
}

/** An audience moved one place up (-1) or down (1): the sort_order of every audience that changes, renumbered 0, 1, 2 ... */
export function moveAudience(list: BookAudience[], id: string, dir: -1 | 1): { id: string; sort_order: number }[] {
  const order = sortAudiences(list)
  const k = order.findIndex((a) => a.id === id)
  const j = k + dir
  if (k < 0 || j < 0 || j >= order.length) return []
  const next = [...order]
  ;[next[k], next[j]] = [next[j], next[k]]
  return next.map((a, i) => ({ id: a.id, sort_order: i })).filter((p) => list.find((a) => a.id === p.id)!.sort_order !== p.sort_order)
}

/** A tag row's photo key: a journal photo's id, or b:<book photo id>. */
export function photoKeyOf(row: Pick<BookPhotoAudience, 'entry_photo_id' | 'book_photo_id'>): string {
  return row.book_photo_id ? bookPhotoKey(row.book_photo_id) : row.entry_photo_id ?? ''
}

/** Each photo's audiences (ids), by photo key. Photos with none are not in the map. */
export function tagsByPhoto(rows: BookPhotoAudience[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const r of rows) {
    const key = photoKeyOf(r)
    if (!key) continue
    if (!out.has(key)) out.set(key, new Set())
    out.get(key)!.add(r.audience_id)
  }
  return out
}

/** A photo's audiences in their order (none: Everyone). */
export function photoAudiences(key: string, tags: Map<string, Set<string>>, audiences: BookAudience[]): BookAudience[] {
  const mine = tags.get(key)
  return mine ? sortAudiences(audiences).filter((a) => mine.has(a.id)) : []
}

/** New tag rows for the photos `keys` that do not have the audience yet (ids made here, so an Undo can take exactly these away). */
export function tagRowsToAdd(
  bookId: string,
  audienceId: string,
  keys: string[],
  tags: Map<string, Set<string>>,
  userId: string | null,
  newId: () => string = () => crypto.randomUUID(),
): BookPhotoAudience[] {
  const seen = new Set<string>()
  const out: BookPhotoAudience[] = []
  for (const key of keys) {
    if (!key || seen.has(key) || tags.get(key)?.has(audienceId)) continue
    seen.add(key)
    const book = isBookPhotoId(key)
    out.push({
      id: newId(),
      book_id: bookId,
      audience_id: audienceId,
      entry_photo_id: book ? null : key,
      book_photo_id: book ? key.slice(BOOK_PHOTO_PREFIX.length) : null,
      created_by: userId,
    })
  }
  return out
}

/** The tag rows that take the audience away from the photos `keys`. */
export function tagRowsToRemove(audienceId: string, keys: string[], rows: BookPhotoAudience[]): BookPhotoAudience[] {
  const set = new Set(keys)
  return rows.filter((r) => r.audience_id === audienceId && set.has(photoKeyOf(r)))
}

/** How many photos and pages an audience is on (for Delete). */
export function audienceUse(audienceId: string, photoRows: BookPhotoAudience[], itemRows: BookItemAudience[]): { photos: number; pages: number } {
  return {
    photos: new Set(photoRows.filter((r) => r.audience_id === audienceId).map(photoKeyOf)).size,
    pages: new Set(itemRows.filter((r) => r.audience_id === audienceId).map((r) => r.item_id)).size,
  }
}

/** Each item's audiences (ids), by item id. Items with none (everyone) are not in the map. */
export function audiencesByItem(rows: BookItemAudience[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const r of rows) {
    if (!out.has(r.item_id)) out.set(r.item_id, new Set())
    out.get(r.item_id)!.add(r.audience_id)
  }
  return out
}

/** The rows that make an item's audiences `next` (empty: everyone): what to add and what to take away. */
export function itemAudienceChanges(
  bookId: string,
  itemId: string,
  next: string[],
  rows: BookItemAudience[],
  userId: string | null,
  newId: () => string = () => crypto.randomUUID(),
): { add: BookItemAudience[]; remove: BookItemAudience[] } {
  const mine = rows.filter((r) => r.item_id === itemId)
  const want = new Set(next)
  const have = new Set(mine.map((r) => r.audience_id))
  return {
    add: [...want].filter((a) => !have.has(a)).map((a) => ({ id: newId(), book_id: bookId, audience_id: a, item_id: itemId, created_by: userId })),
    remove: mine.filter((r) => !want.has(r.audience_id)),
  }
}

// ── The tagging tray ─────────────────────────────────────────────────────────

/** A photo in the tray: its key and its day ('' when it has no date). */
export interface TrayPhoto {
  key: string
  day: string
}

/** The photos by day, oldest first, the undated last; within a day as given. */
export function trayDays(photos: TrayPhoto[]): { day: string; keys: string[] }[] {
  const by = new Map<string, string[]>()
  for (const p of photos) {
    if (!by.has(p.day)) by.set(p.day, [])
    by.get(p.day)!.push(p.key)
  }
  return [...by.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
    .map(([day, keys]) => ({ day, keys }))
}

/** A day as the tray heads it: "Sat, Jul 5, 2025", or "No date". */
export function dayLabel(day: string): string {
  if (!day) return 'No date'
  const d = parse(day, 'yyyy-MM-dd', new Date())
  return Number.isNaN(d.getTime()) ? day : format(d, 'EEE, MMM d, yyyy')
}

export type TrayFilter = 'all' | 'untagged' | string

/** The keys the filter shows: every photo, the photos with no tag, or the photos tagged for one audience. */
export function filterKeys(keys: string[], filter: TrayFilter, tags: Map<string, Set<string>>): string[] {
  if (filter === 'all') return keys
  if (filter === 'untagged') return keys.filter((k) => !tags.get(k)?.size)
  return keys.filter((k) => !!tags.get(k)?.has(filter))
}

/** Shift-click: every key from `anchor` to `key` in `order`, both included (in either direction); just `key` without an anchor. */
export function rangeKeys(order: string[], anchor: string | null, key: string): string[] {
  const a = anchor ? order.indexOf(anchor) : -1
  const b = order.indexOf(key)
  if (b < 0) return []
  if (a < 0) return [key]
  return order.slice(Math.min(a, b), Math.max(a, b) + 1)
}

/** The photos taken from `from` to `to` (yyyy-MM-dd, either may be empty: open), undated photos never. */
export function keysInDates(photos: TrayPhoto[], from: string, to: string): string[] {
  const [lo, hi] = from && to && from > to ? [to, from] : [from, to]
  return photos.filter((p) => p.day && (!lo || p.day >= lo) && (!hi || p.day <= hi)).map((p) => p.key)
}

/** How many of the selected photos have the audience: none, some or all. */
export function selectionHas(keys: string[], audienceId: string, tags: Map<string, Set<string>>): number {
  return keys.filter((k) => tags.get(k)?.has(audienceId)).length
}

// ── Duplicate book ───────────────────────────────────────────────────────────

/**
 * A book's audiences, photo tags and page restrictions for its copy: new
 * ids, the copy's book id, book photos (`b:` keys) and items mapped to the
 * copy's (`photoKey`, `itemId`); rows whose book photo or item has no copy
 * are left out. Journal photos keep their ids.
 */
export function duplicateAudiences(
  copyId: string,
  audiences: BookAudience[],
  photoRows: BookPhotoAudience[],
  itemRows: BookItemAudience[],
  photoKey: (key: string) => string | null,
  itemId: (id: string) => string | null,
  userId: string | null,
  newId: () => string = () => crypto.randomUUID(),
): { audiences: Omit<BookAudience, 'created_at'>[]; photos: BookPhotoAudience[]; items: BookItemAudience[]; ids: Map<string, string> } {
  const ids = new Map(audiences.map((a) => [a.id, newId()]))
  // The audience's own wording (054) comes along; before 054 the keys are missing and stay out of the insert.
  const outAudiences = audiences.map((a) => ({
    id: ids.get(a.id)!,
    book_id: copyId,
    name: a.name,
    color: a.color,
    sort_order: a.sort_order,
    created_by: userId,
    ...(a.cover_title !== undefined ? { cover_title: a.cover_title } : {}),
    ...(a.subtitle !== undefined ? { subtitle: a.subtitle } : {}),
    ...(a.byline !== undefined ? { byline: a.byline } : {}),
    ...(a.cover_date_line !== undefined ? { cover_date_line: a.cover_date_line } : {}),
    ...(a.dedication !== undefined ? { dedication: a.dedication } : {}),
  }))
  const photos: BookPhotoAudience[] = []
  for (const r of photoRows) {
    const audience = ids.get(r.audience_id)
    const key = photoKey(photoKeyOf(r))
    if (!audience || !key) continue
    const book = isBookPhotoId(key)
    photos.push({ id: newId(), book_id: copyId, audience_id: audience, entry_photo_id: book ? null : key, book_photo_id: book ? key.slice(BOOK_PHOTO_PREFIX.length) : null, created_by: userId })
  }
  const items: BookItemAudience[] = []
  for (const r of itemRows) {
    const audience = ids.get(r.audience_id)
    const item = itemId(r.item_id)
    if (!audience || !item) continue
    items.push({ id: newId(), book_id: copyId, audience_id: audience, item_id: item, created_by: userId })
  }
  return { audiences: outAudiences, photos, items, ids }
}

/** Custom page text per audience (054) for a book's copy: the copy's audiences (`ids`) and items; rows with neither are left out. */
export function duplicateItemTexts(
  copyId: string,
  rows: BookItemAudienceText[],
  ids: Map<string, string>,
  itemId: (id: string) => string | null,
  userId: string | null,
  newId: () => string = () => crypto.randomUUID(),
): BookItemAudienceText[] {
  const out: BookItemAudienceText[] = []
  for (const r of rows) {
    const audience = ids.get(r.audience_id)
    const item = itemId(r.item_id)
    if (!audience || !item || (r.custom_title == null && r.custom_body == null && r.custom_subtitle == null)) continue
    out.push({
      id: newId(),
      book_id: copyId,
      audience_id: audience,
      item_id: item,
      custom_title: r.custom_title,
      custom_body: r.custom_body,
      // A chapter page's own subtitle (059), only when there is one, so a copy made before 059 still inserts.
      ...(r.custom_subtitle != null ? { custom_subtitle: r.custom_subtitle } : {}),
      updated_by: userId,
    })
  }
  return out
}
