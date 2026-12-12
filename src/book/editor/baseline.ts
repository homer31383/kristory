import { format, parse } from 'date-fns'
import { LAYOUTS, type LayoutId } from '../catalog'
import { sizeChanges } from '../textSize'
import { turnOf } from '../rotate'
import type { BookItem, BookLeftOut, BookPhotoSlot } from '../../types'
import { colorChanges } from '../pageColor'

/**
 * Accept and Revert page edits (the preview panel). When the panel opens on
 * an item it remembers that item's book-only fields as a baseline, in memory
 * only (no column, nothing stored). Until the first change the baseline
 * follows the saved row, so a refetch, or something the other person saved
 * before, is never counted as "your edit"; the first change fixes it. Every
 * other item the panel writes for this page (a photo moved onto the
 * neighbouring entry, custom pages renumbered by a date change, a photo page
 * emptied and deleted) gets its own baseline the first time, so Revert puts
 * them all back together. Done is never part of it.
 */

/** Everything Revert puts back: every book-only field the panel can change, Done excluded. */
export const REVERT_FIELDS = [
  'included',
  'sort_key',
  'photo_ids',
  'hero_photo_id',
  'layout_override',
  'page_layouts',
  'hidden_text',
  'text_copy',
  'heading_title',
  'heading_date',
  'heading_hide_date',
  'heading_source_hash',
  'page_breaks',
  'caption_override',
  'seg_captions',
  'photo_sizes',
  'page_colors',
  'left_out',
  'combine',
  'custom_date',
  'custom_title',
  'custom_show_date',
  'custom_author',
  'custom_body',
  'chapter_page',
  'page_sizes',
  'pin_side',
] as const

export type RevertField = (typeof REVERT_FIELDS)[number]
export type Snapshot = Pick<BookItem, RevertField>

/** An item's revertable fields, with missing values read as their defaults (as the draft reads them). */
export function snapshotOf(i: BookItem): Snapshot {
  return {
    included: i.included,
    sort_key: i.sort_key,
    photo_ids: i.photo_ids ?? [],
    hero_photo_id: i.hero_photo_id ?? null,
    layout_override: i.layout_override ?? null,
    page_layouts: i.page_layouts ?? [],
    hidden_text: i.hidden_text ?? [],
    text_copy: i.text_copy ?? [],
    heading_title: i.heading_title ?? null,
    heading_date: i.heading_date ?? null,
    heading_hide_date: i.heading_hide_date ?? false,
    heading_source_hash: i.heading_source_hash ?? null,
    page_breaks: i.page_breaks ?? [],
    caption_override: i.caption_override ?? null,
    seg_captions: i.seg_captions ?? [],
    photo_sizes: i.photo_sizes ?? [],
    page_colors: i.page_colors ?? [],
    left_out: i.left_out ?? [],
    combine: i.combine ?? null,
    custom_date: i.custom_date ?? null,
    custom_title: i.custom_title ?? null,
    custom_show_date: i.custom_show_date ?? true,
    custom_author: i.custom_author,
    custom_body: i.custom_body ?? null,
    chapter_page: i.chapter_page ?? null,
    ...('page_sizes' in i ? { page_sizes: i.page_sizes ?? [] } : {}),
    pin_side: i.pin_side ?? null,
  }
}

/**
 * JSON with object keys sorted. The database stores these columns as jsonb,
 * which reorders keys, so a value read back compares equal to the one saved.
 */
export function canonJson(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, (x as Record<string, unknown>)[k]]))
      : x,
  )
}

export const sameValue = (a: unknown, b: unknown) => canonJson(a ?? null) === canonJson(b ?? null)

/** The fields that differ between two snapshots, in REVERT_FIELDS order. */
export function changedFields(before: Snapshot, now: Snapshot): RevertField[] {
  return REVERT_FIELDS.filter((f) => !sameValue(before[f], now[f]))
}

export interface Tracked {
  /** The baseline. */
  before: Snapshot
  /** The whole row at the baseline, to make a deleted page again with the same id. */
  row: BookItem
  /** The last value this panel saved for each field (a different saved value came from someone else). */
  mine: Partial<Snapshot>
  /** Deleted by this panel (a photo page emptied by a move or merge). */
  deleted: boolean
}

export interface Session {
  /** The panel's item. */
  itemId: string
  /** Null until the first change: the baseline is the saved row as it is. */
  tracked: Record<string, Tracked> | null
  /** A move emptied and deleted the panel's item: the panel moves to this item and the session goes with it. */
  carryTo: string | null
}

export const openSession = (itemId: string): Session => ({ itemId, tracked: null, carryTo: null })

/** The first change: fixes the panel item's baseline at what the panel shows now. */
export function freeze(s: Session, saved: BookItem, shown: Snapshot): Session {
  if (s.tracked || saved.id !== s.itemId) return s
  return { ...s, tracked: { [saved.id]: { before: shown, row: { ...saved, ...shown }, mine: {}, deleted: false } } }
}

/** Gives other items a baseline (their row as it is now) before this panel first writes or deletes them. */
export function track(s: Session, rows: BookItem[]): Session {
  if (!s.tracked) return s
  const t = { ...s.tracked }
  for (const r of rows) if (!t[r.id]) t[r.id] = { before: snapshotOf(r), row: r, mine: {}, deleted: false }
  return { ...s, tracked: t }
}

/** Records what this panel saved on a tracked item (only the revertable fields). */
export function recordMine(s: Session, id: string, patch: Partial<BookItem>): Session {
  const t = s.tracked?.[id]
  if (!t) return s
  const mine: Partial<Snapshot> = { ...t.mine }
  for (const f of REVERT_FIELDS) if (f in patch) (mine as Record<string, unknown>)[f] = patch[f]
  return { ...s, tracked: { ...s.tracked, [id]: { ...t, mine } } }
}

export function markDeleted(s: Session, id: string, deleted = true): Session {
  const t = s.tracked?.[id]
  return t ? { ...s, tracked: { ...s.tracked, [id]: { ...t, deleted } } } : s
}

/**
 * The tracked items that differ from their baseline now (a page this panel
 * deleted always does). `nowOf` gives an item's current state (the panel's
 * item with its unsaved draft), null when it is gone.
 */
export function editedIds(s: Session | null, nowOf: (id: string) => Snapshot | null): string[] {
  if (!s?.tracked) return []
  return Object.entries(s.tracked)
    .filter(([id, t]) => {
      if (t.deleted) return true
      const now = nowOf(id)
      return !!now && changedFields(t.before, now).length > 0
    })
    .map(([id]) => id)
}

export type Step =
  | { kind: 'update'; id: string; patch: Partial<Snapshot> }
  | { kind: 'create'; id: string; row: BookItem }
  | { kind: 'delete'; id: string }

/** One write of a revert and the write that undoes it. */
export interface RevertStep {
  do: Step
  undo: Step
}

/** A field someone else changed after the baseline: reverting undoes their change too. */
export interface Conflict {
  id: string
  field: RevertField
  /** The baseline value (what Revert writes). */
  before: unknown
  /** The saved value now (what would be lost). */
  now: unknown
  /** Who saved the item last. */
  by: string | null
}

export interface ItemChange {
  id: string
  /** The row as it was at the baseline (for its name, even when it was deleted). */
  row: BookItem
  fields: RevertField[]
  /** Deleted by this panel: Revert makes it again. */
  remade: boolean
  /** The photo changes since the baseline that Revert undoes, in words ("2 crops, 1 photo moved"). */
  photos: string | null
  /** Left-out text pages (050) since the baseline, in words ("1 page left out"). */
  leftOut?: string | null
  /** Combined days (051) since the baseline, in words ("Days combined"). */
  combine?: string | null
  /** Page colors (056) since the baseline, in words ("2 page colors changed"). */
  colors?: string | null
  sizes?: string | null
}

export interface RevertPlan {
  /** Creates first (nothing is lost if a later write fails), then updates. */
  steps: RevertStep[]
  changes: ItemChange[]
  conflicts: Conflict[]
  /** Items this page changed that someone else deleted since: left as they are. */
  gone: BookItem[]
}

/**
 * What Revert writes, from a fresh read of every tracked item (`fresh`, the
 * rows as saved now; read only). Each item gets one update with only the
 * fields that differ from its baseline; a page this panel deleted is made
 * again with its old id and row. A field that differs and is not the value
 * this panel last saved was changed by someone else: it is listed as a
 * conflict (Revert still puts the baseline back, after a warning).
 */
export function planRevert(s: Session, fresh: BookItem[]): RevertPlan {
  const byId = new Map(fresh.map((r) => [r.id, r]))
  const creates: RevertStep[] = []
  const updates: RevertStep[] = []
  const changes: ItemChange[] = []
  const conflicts: Conflict[] = []
  const gone: BookItem[] = []
  for (const [id, t] of Object.entries(s.tracked ?? {})) {
    const row = byId.get(id)
    if (t.deleted) {
      if (row) continue
      const remade = { ...t.row, ...t.before }
      creates.push({ do: { kind: 'create', id, row: remade }, undo: { kind: 'delete', id } })
      changes.push({ id, row: t.row, fields: [], remade: true, photos: null })
      continue
    }
    if (!row) {
      gone.push(t.row)
      continue
    }
    const now = snapshotOf(row)
    const fields = changedFields(t.before, now)
    if (fields.length === 0) continue
    const patch: Partial<Snapshot> = {}
    const back: Partial<Snapshot> = {}
    for (const f of fields) {
      ;(patch as Record<string, unknown>)[f] = t.before[f]
      ;(back as Record<string, unknown>)[f] = now[f]
      if (!(f in t.mine) || !sameValue(t.mine[f], now[f])) conflicts.push({ id, field: f, before: t.before[f], now: now[f], by: row.updated_by ?? null })
    }
    updates.push({ do: { kind: 'update', id, patch }, undo: { kind: 'update', id, patch: back } })
    changes.push({
      id,
      row: t.row,
      fields,
      remade: false,
      photos: fields.includes('photo_ids') ? photoChanges(t.before.photo_ids, now.photo_ids) : null,
      leftOut: fields.includes('left_out') ? leftOutChanges(t.before.left_out, now.left_out) : null,
      combine: fields.includes('combine') ? combineChanges(t.before.combine, now.combine) : null,
      colors: fields.includes('page_colors') ? colorChanges(t.before.page_colors, now.page_colors) : null,
      sizes: fields.includes('page_sizes') ? sizeChanges(t.before.page_sizes, now.page_sizes) : null,
    })
  }
  return { steps: [...creates, ...updates], changes, conflicts, gone }
}

/** The writes that undo the first `done` steps of a revert: in reverse, so photos are back on their pages before a page made again is deleted. */
export const undoSteps = (steps: RevertStep[], done = steps.length): Step[] => steps.slice(0, done).reverse().map((s) => s.undo)

/** The session after a revert's writes: what this panel saved is now the baseline, pages made again are no longer deleted. */
export function afterRevert(s: Session, written: Step[]): Session {
  let next = s
  for (const w of written) {
    if (w.kind === 'create') next = markDeleted(next, w.id, false)
    else if (w.kind === 'update') next = recordMine(next, w.id, w.patch as Partial<BookItem>)
  }
  return next
}

/**
 * The session after Undo of a revert: the pages made again are deleted
 * again, and for every field put back, what this panel had saved before the
 * revert counts again (so another person's change is still told apart).
 */
export function afterUndo(s: Session, pre: Session, written: Step[]): Session {
  let next = s
  for (const w of written) {
    if (w.kind === 'delete') next = markDeleted(next, w.id, true)
    else if (w.kind === 'update') {
      const t = next.tracked?.[w.id]
      if (!t) continue
      const mine: Partial<Snapshot> = { ...t.mine }
      const old = pre.tracked?.[w.id]?.mine ?? {}
      for (const f of Object.keys(w.patch) as RevertField[]) {
        if (f in old) (mine as Record<string, unknown>)[f] = old[f]
        else delete mine[f]
      }
      next = { ...next, tracked: { ...next.tracked, [w.id]: { ...t, mine } } }
    }
  }
  return next
}

/** The items cache after some steps were written (the same stamps the save adds). */
export function applySteps(items: BookItem[], steps: Step[], userId: string | null, now: string): BookItem[] {
  let out = items
  for (const s of steps) {
    if (s.kind === 'update') out = out.map((i) => (i.id === s.id ? { ...i, ...s.patch, updated_by: userId, updated_at: now } : i))
    else if (s.kind === 'create') out = out.some((i) => i.id === s.id) ? out : [...out, { ...s.row, updated_by: userId, updated_at: now }]
    else out = out.filter((i) => i.id !== s.id)
  }
  return [...out].sort((a, b) => a.sort_key - b.sort_key)
}

// ── Words for the confirmation ───────────────────────────────────────────────

/** A book item in a few words, for the Revert question ("July 3 entry", "Photo page, July 5"). */
export function itemLabel(row: BookItem, entryDate: string | null): string {
  const day = row.kind === 'custom' ? row.custom_date : entryDate
  const d = day ? format(parse(day, 'yyyy-MM-dd', new Date()), 'MMMM d') : null
  if (row.kind === 'entry') return d ? `${d} entry` : 'Journal entry'
  const title = row.custom_title?.trim()
  if (row.custom_style === 'chapter') return title ? `Chapter "${title}"` : 'Chapter'
  if (title) return `"${title}"`
  const photoPage = (row.photo_ids?.length ?? 0) > 0 && !row.custom_body?.replace(/<[^>]+>/g, '').trim()
  return `${photoPage ? 'Photo page' : 'Custom page'}${d ? `, ${d}` : ''}`
}

export const FIELD_LABEL: Record<RevertField, string> = {
  included: 'In book',
  sort_key: 'Position in the book',
  photo_ids: 'Photos',
  hero_photo_id: 'Photos',
  layout_override: 'Layout',
  page_layouts: 'Page layouts',
  hidden_text: 'Hidden text',
  text_copy: 'Book-only text',
  heading_title: 'Title',
  heading_date: 'Date line',
  heading_hide_date: 'Date line',
  heading_source_hash: 'Heading',
  page_breaks: 'Page breaks',
  caption_override: 'Page caption',
  seg_captions: 'Page caption',
  photo_sizes: 'Photo sizes',
  page_colors: 'Page colors',
  left_out: 'Left-out pages',
  combine: 'Combined days',
  custom_date: 'Date',
  custom_title: 'Title',
  custom_show_date: 'Show date',
  custom_author: 'Author',
  custom_body: 'Text',
  chapter_page: 'Chapter page',
  page_sizes: 'Text sizes',
  pin_side: 'Side',
}

/** The changed fields in words, once each ("Photos (2 crops)", "Layout", "1 page left out", ...). */
export function changeLabels(
  fields: RevertField[],
  photos: string | null = null,
  leftOut: string | null = null,
  combine: string | null = null,
  colors: string | null = null,
  sizes: string | null = null,
): string[] {
  const out: string[] = []
  for (const f of fields) {
    if (f === 'heading_source_hash' && fields.some((g) => g === 'heading_title' || g === 'heading_date' || g === 'heading_hide_date')) continue
    const label =
      f === 'photo_ids' || f === 'hero_photo_id'
        ? photos
          ? `Photos (${photos})`
          : 'Photos'
        : f === 'left_out' && leftOut
          ? leftOut.charAt(0).toUpperCase() + leftOut.slice(1)
          : f === 'combine' && combine
            ? combine
            : f === 'page_colors' && colors
              ? colors.charAt(0).toUpperCase() + colors.slice(1)
              : f === 'page_sizes' && sizes
                ? sizes.charAt(0).toUpperCase() + sizes.slice(1)
                : FIELD_LABEL[f]
    if (!out.some((l) => l === label || (label.startsWith('Photos') && l.startsWith('Photos')))) out.push(label)
  }
  return out
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const cropOfSlot = (s: BookPhotoSlot) => canonJson([s.focal_x ?? 0.5, s.focal_y ?? 0.5, s.zoom ?? 1])
const placeOfSlot = (s: BookPhotoSlot) => canonJson([s.page ?? null, s.full ?? null, s.seg ?? null])

/**
 * Left-out text pages (050) from `from` to `to`, in words: ranges only added
 * ("1 page left out"), only removed ("1 page added back"), or both (pages
 * next to each other merged or split: "left-out pages changed").
 */
export function leftOutChanges(from: BookLeftOut[] | null | undefined, to: BookLeftOut[] | null | undefined): string | null {
  const a = (from ?? []).map((r) => canonJson(r))
  const b = (to ?? []).map((r) => canonJson(r))
  const added = b.filter((x) => !a.includes(x)).length
  const removed = a.filter((x) => !b.includes(x)).length
  if (added && removed) return 'left-out pages changed'
  if (added) return `${plural(added, 'page')} left out`
  if (removed) return `${plural(removed, 'page')} added back`
  return null
}

/**
 * Combined days (051) from `from` to `to` on a group's first day, in words:
 * what Revert undoes ("Days combined", "Days separated", "Combined days
 * changed"; with only the photos, the look or the other photos' choice
 * changed: "Combined page photos changed", "Combined page look changed",
 * "Other photos changed").
 */
export function combineChanges(from: BookItem['combine'] | null | undefined, to: BookItem['combine'] | null | undefined): string | null {
  if (sameValue(from, to)) return null
  if (!from) return 'Days combined'
  if (!to) return 'Days separated'
  const days = (c: NonNullable<BookItem['combine']>) => ({ with: c.with ?? [], overflow: c.overflow ?? null })
  if (!sameValue(days(from), days(to))) return 'Combined days changed'
  const parts: string[] = []
  if (!sameValue(from.photos ?? null, to.photos ?? null)) parts.push('Combined page photos changed')
  if ((from.layout ?? null) !== (to.layout ?? null)) parts.push('Combined page look changed')
  if ((from.rest ?? null) !== (to.rest ?? null)) parts.push('Other photos changed')
  return parts.length ? parts.join(', ') : 'Combined days changed'
}

/** How the photos differ from `from` to `to`, in words: replaced, swapped, added, removed, moved, taken off the page or put back, crops, captions, times, bleed marks. */
export function photoChanges(from: BookPhotoSlot[], to: BookPhotoSlot[]): string | null {
  const a = new Map(from.map((s, k) => [s.photo_id, { s, k }]))
  const b = new Map(to.map((s, k) => [s.photo_id, { s, k }]))
  // Replace photo: a new photo in a slot that names the photo it replaced (or, the other way, a replaced photo put back).
  const gone = new Set(from.filter((s) => !b.has(s.photo_id)).map((s) => s.photo_id))
  let replaced = 0
  for (const t of to) {
    if (a.has(t.photo_id)) continue
    const back = from.find((s) => gone.has(s.photo_id) && s.replaced?.photo_id === t.photo_id)
    const old = t.replaced && gone.has(t.replaced.photo_id) ? t.replaced.photo_id : back?.photo_id
    if (old) {
      replaced++
      gone.delete(old)
    }
  }
  const added = to.filter((s) => !a.has(s.photo_id)).length - replaced
  const removed = from.filter((s) => !b.has(s.photo_id)).length - replaced
  let moved = 0
  let crops = 0
  let captions = 0
  let times = 0
  let bleeds = 0
  let turns = 0
  let keptOn = 0
  let keptOff = 0
  let takenOff = 0
  let putBack = 0
  // Photo pages left out or added back (050), counted by page.
  const pagesOut = new Set<string>()
  const pagesBack = new Set<string>()
  const pageKey = (s: BookPhotoSlot) => `${s.seg ?? 0}:${s.page ?? 0}`
  const outChanged = from.some((s) => !!s.out !== !!b.get(s.photo_id)?.s.out)
  const keptA = from.filter((s) => b.has(s.photo_id)).map((s) => s.photo_id)
  const keptB = to.filter((s) => a.has(s.photo_id)).map((s) => s.photo_id)
  // Swap: two photos that took each other's place (page and order); the bleed marks stay with the places.
  const posA = new Map(keptA.map((id, k) => [id, `${placeOfSlot(a.get(id)!.s)}#${k}`]))
  const posB = new Map(keptB.map((id, k) => [id, `${placeOfSlot(b.get(id)!.s)}#${k}`]))
  const atA = new Map([...posA].map(([id, p]) => [p, id]))
  const swapped = new Set<string>()
  for (const id of keptA) {
    if (swapped.has(id) || posA.get(id) === posB.get(id)) continue
    const other = atA.get(posB.get(id)!)
    if (other && other !== id && !swapped.has(other) && posB.get(other) === posA.get(id)) {
      swapped.add(id)
      swapped.add(other)
    }
  }
  const swaps = swapped.size / 2
  for (const [id, { s }] of a) {
    const t = b.get(id)?.s
    if (!t) continue
    if (swapped.has(id)) {
      if (cropOfSlot(s) !== cropOfSlot(t)) crops++
      if (canonJson(turnOf(s)) !== canonJson(turnOf(t))) turns++
      // Keep my order belongs to the page: compared with the photo that held this place before.
      const was = a.get(atA.get(posB.get(id)!)!)!.s
      if (!!was.keep_order !== !!t.keep_order) {
        if (t.keep_order) keptOn++
        else keptOff++
      }
      continue
    }
    // Taken off the page or put back (Remove from this page) is told apart from a move.
    if (!!s.off !== !!t.off) {
      if (t.off) takenOff++
      else putBack++
    } else if (!!s.out !== !!t.out) {
      if (t.out) pagesOut.add(pageKey(t))
      else pagesBack.add(pageKey(s))
    } else if (outChanged && s.page == null && t.page != null && !t.full) {
      // Placed by hand so a page could be left out (materialize()): where it prints did not change.
    } else if (placeOfSlot(s) !== placeOfSlot(t) || keptA.indexOf(id) !== keptB.indexOf(id)) moved++
    if (cropOfSlot(s) !== cropOfSlot(t)) crops++
    if ((s.caption ?? '') !== (t.caption ?? '') || (s.show_time ?? null) !== (t.show_time ?? null)) captions++
    if ((s.time ?? null) !== (t.time ?? null)) times++
    if (!!s.bleed !== !!t.bleed) bleeds++
    if (canonJson(turnOf(s)) !== canonJson(turnOf(t))) turns++
    if (!!s.keep_order !== !!t.keep_order) {
      if (t.keep_order) keptOn++
      else keptOff++
    }
  }
  const parts = [
    replaced && (replaced === 1 ? 'Replaced photo' : `Replaced ${replaced} photos`),
    swaps && (swaps === 1 ? 'Swapped photos' : `Swapped photos (${swaps} pairs)`),
    added && `${plural(added, 'photo')} added`,
    removed && `${plural(removed, 'photo')} removed`,
    moved && `${plural(moved, 'photo')} moved`,
    takenOff && `${plural(takenOff, 'photo')} taken off the page`,
    putBack && `${plural(putBack, 'photo')} put back on the page`,
    pagesOut.size && `${plural(pagesOut.size, 'photo page')} left out`,
    pagesBack.size && `${plural(pagesBack.size, 'photo page')} added back`,
    crops && plural(crops, 'crop'),
    captions && plural(captions, 'caption'),
    times && `${plural(times, 'time')} set`,
    bleeds && `${plural(bleeds, 'bleed mark')} changed`,
    turns && `${plural(turns, 'photo')} turned or straightened`,
    keptOn && 'Keep my order turned on',
    keptOff && 'Keep my order turned off',
  ].filter(Boolean) as string[]
  return parts.length ? parts.join(', ') : null
}

const plainText = (html: string) =>
  html
    .replace(/<\/p>\s*<p>/g, ' ')
    .replace(/<br\s*\/?>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

/** A value in a few words for the conflict list: text in quotes, on and off, a layout's name. */
export function valueText(field: RevertField, v: unknown): string | null {
  if (field === 'included' || field === 'heading_hide_date' || field === 'custom_show_date') return v ? 'on' : 'off'
  if (field === 'layout_override') return v ? LAYOUTS[v as LayoutId]?.label ?? String(v) : 'Auto'
  if (field === 'custom_author') return v ? String(v) : 'none'
  if (field === 'caption_override' || field === 'heading_title' || field === 'heading_date' || field === 'custom_title' || field === 'custom_date' || field === 'custom_body') {
    if (v == null || v === '') return 'empty'
    const t = field === 'custom_body' ? plainText(String(v)) : String(v)
    return `"${t.length > 60 ? `${t.slice(0, 57)}...` : t}"`
  }
  return null
}

/** One conflict in words: "Page caption ("Lake at dusk" goes back to "Lake")". */
export function conflictText(c: Conflict): string {
  if (c.field === 'photo_ids' || c.field === 'hero_photo_id') {
    const d = c.field === 'photo_ids' ? photoChanges(c.before as BookPhotoSlot[], c.now as BookPhotoSlot[]) : null
    return d ? `Photos (${d})` : 'Photos'
  }
  const a = valueText(c.field, c.now)
  const b = valueText(c.field, c.before)
  return a && b ? `${FIELD_LABEL[c.field]} (${a} goes back to ${b})` : FIELD_LABEL[c.field]
}

/** Conflicts in words, once per label, for one item. */
export function conflictLines(conflicts: Conflict[]): string[] {
  const out: string[] = []
  for (const c of conflicts) {
    if (c.field === 'heading_source_hash' && conflicts.some((d) => d.field === 'heading_title' || d.field === 'heading_date' || d.field === 'heading_hide_date')) continue
    if (c.field === 'hero_photo_id' && conflicts.some((d) => d.field === 'photo_ids')) continue
    const line = conflictText(c)
    if (!out.includes(line)) out.push(line)
  }
  return out
}
