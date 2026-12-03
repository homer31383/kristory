import type { BookItem, BookPhotoRow } from '../types'
import { bookPhotoKey } from './model'
import { groupByDay, type PlanGroup } from './importPlan'
import { joinsEntry, planImport, TRAY, whereLine, type DayEntry, type GroupFate, type ImportPlan } from './newBookPlan'

/**
 * "Place tray photos on their days", the pure part. The photo tray is the
 * book's own photos (book_photos) that no item uses: no slot of any item's
 * photo_ids names them, so they print nowhere. Those with a capture time
 * (taken_at) are grouped by day as Import groups them (optional time gap,
 * Photos per page) and go on that day: onto the day's journal entry page
 * when the day is set to (by default when the entry prints), else onto
 * photo pages of their own. The book's dates do not matter: they only pick
 * journal entries. Photos with no capture time stay in the tray. Nothing
 * here reads or writes; the screen is src/book/PlaceTray.tsx.
 */

export interface TrayPhoto {
  /** The book_photos id. */
  key: string
  /** The capture time as "yyyy-MM-ddTHH:mm:ss" (local wall time), or null. */
  takenAt: string | null
  row: BookPhotoRow
}

/** The book photos no item uses (Include off and kept-off slots count as used: they belong to their item). */
export function trayRows(rows: BookPhotoRow[], items: Pick<BookItem, 'photo_ids'>[]): BookPhotoRow[] {
  const used = new Set(items.flatMap((i) => (i.photo_ids ?? []).map((s) => s.photo_id)))
  // A photo left out of the book (057) stays stored but is not offered.
  return rows.filter((r) => !r.left_out && !used.has(bookPhotoKey(r.id)))
}

/** taken_at as the wall time the import uses ("2025-07-17T23:30:00"), from what the database returns; null when it is not a time. */
export function wallTimeOf(t: string | null | undefined): string | null {
  const m = t ? /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?/.exec(t) : null
  return m ? `${m[1]}T${m[2]}${m[3] ?? ':00'}` : null
}

/** The tray split into photos with a capture time and photos without. */
export function trayPhotos(rows: BookPhotoRow[], items: Pick<BookItem, 'photo_ids'>[]): { dated: TrayPhoto[]; undated: BookPhotoRow[] } {
  const dated: TrayPhoto[] = []
  const undated: BookPhotoRow[] = []
  for (const row of trayRows(rows, items)) {
    const takenAt = wallTimeOf(row.taken_at)
    if (takenAt) dated.push({ key: row.id, takenAt, row })
    else undated.push(row)
  }
  return { dated, undated }
}

/** How many tray photos have a capture time: the count on the buttons that open the screen. */
export function datedTrayCount(rows: BookPhotoRow[] | undefined, items: Pick<BookItem, 'photo_ids'>[] | undefined): number {
  return rows && items ? trayPhotos(rows, items).dated.length : 0
}

export interface TrayChoices {
  /** The journal entries the book shows, by day. */
  entryByDay: Map<string, DayEntry> | null
  /** "Journal entry on this day: add these photos to it", set by hand per day. */
  join: Record<string, boolean>
  /** Groups unticked: their photos stay in the tray. */
  off: Set<string>
  /** Photos tapped to stay in the tray. */
  stay: Set<string>
}

/** Where one group of tray photos goes: nowhere (it stays), its day's journal entry page, or photo pages of its own. */
export function trayFate(g: { key: string; day: string }, c: TrayChoices): GroupFate {
  if (c.off.has(g.key)) return { kind: 'skip' }
  const e = c.entryByDay?.get(g.day)
  return e && joinsEntry(g.day, c) ? { kind: 'attach', entryId: e.id } : { kind: 'pages' }
}

export interface TrayPlan {
  groups: PlanGroup<TrayPhoto>[]
  plan: ImportPlan<TrayPhoto>
  /** Photos that stay in the tray: no capture time, tapped, or on an unticked day. */
  stays: number
}

/** The plan for the tray's dated photos, grouped by day (and time gap), as Import plans them. */
export function planTray(dated: TrayPhoto[], undatedCount: number, o: { gap: number | null; perPage: number | null; choices: TrayChoices }): TrayPlan {
  const groups = groupByDay(dated, o.gap)
  const plan = planImport({
    groups,
    undated: [],
    take: (p) => !o.choices.stay.has(p.key),
    assignOf: () => TRAY,
    perPage: o.perPage,
    fate: (g) => trayFate(g, o.choices),
  })
  return { groups, plan, stays: undatedCount + dated.length - plan.photos.length }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "23 photos in the tray: 21 with a capture date, 2 without (they stay in the tray)." */
export function trayTopLine(dated: number, undated: number): string {
  const total = dated + undated
  if (total === 0) return 'The photo tray is empty: every photo of this book is on a page.'
  if (undated === 0) return `${plural(total, 'photo', 'photos')} in the tray, all with a capture date.`
  if (dated === 0) return `${plural(total, 'photo', 'photos')} in the tray, none with a capture date, so they stay in the tray.`
  return `${plural(total, 'photo', 'photos')} in the tray: ${dated} with a capture date, ${undated} without (they stay in the tray).`
}

interface Counts {
  attached: number
  entries: number
  pagePhotos: number
  pages: number
  stays: number
}

const stayLine = (n: number) => (n ? ` ${plural(n, 'stays', 'stay')} in the tray.` : '')

/** "Places 21 photos: 6 to 2 journal entries' pages, 15 on 6 photo pages. 2 stay in the tray." */
export function trayPlanLine(c: Counts): string {
  const total = c.attached + c.pagePhotos
  if (total === 0) return `Places no photos.${stayLine(c.stays)}`
  return `Places ${plural(total, 'photo', 'photos')}: ${whereLine({ ...c, tray: 0 }, false)}.${stayLine(c.stays)}`
}

/** The summary: "Placed 21 photos: 6 into 2 journal entries' pages, 15 on 6 photo pages. 2 stay in the tray." */
export function trayDoneLine(c: Counts & { undone?: boolean }): string {
  const total = c.attached + c.pagePhotos
  if (c.undone) return `Undone. ${total === 1 ? 'The photo is' : `All ${total} photos are`} back in the tray.`
  if (total === 0) return `No photos were placed.${stayLine(c.stays)}`
  return `Placed ${plural(total, 'photo', 'photos')}: ${whereLine({ ...c, tray: 0 }, true)}.${stayLine(c.stays)}`
}
