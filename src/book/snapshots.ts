import { format } from 'date-fns'
import type { PanelOther } from '../hooks/useBookSnapshots'
import type { BookSnapshot } from '../types'

/** Words for the Snapshots view (055): pure, no writes. */

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What a snapshot holds, in a line. */
export function snapshotSummary(s: Pick<BookSnapshot, 'summary'>): string {
  const m = s.summary ?? {}
  const parts = [plural(m.items ?? 0, 'entry or page', 'entries and pages')]
  if (m.audiences) parts.push(plural(m.audiences, 'audience'))
  if (m.photo_tags) parts.push(plural(m.photo_tags, 'photo tag'))
  if (m.item_audiences) parts.push(plural(m.item_audiences, 'page restriction'))
  return parts.join(', ')
}

/** When a snapshot was taken, in local time. */
export const snapshotWhen = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : format(d, 'MMM d, yyyy, h:mm a')
}

/** The default name of a snapshot taken by hand. */
export const defaultSnapshotName = (now: Date = new Date()) => `Snapshot of ${format(now, 'MMM d, h:mm a')}`

/** "Krista has the editing panel open on this book (seen 20 seconds ago)." */
export function othersLine(others: PanelOther[], names: Map<string, string>): string {
  const who = others.map((o) => names.get(o.user_id) ?? 'Someone')
  const ago = Math.min(...others.map((o) => o.seconds_ago))
  const seen = ago < 5 ? 'just now' : `${ago} seconds ago`
  return `${who.join(' and ')} ${who.length === 1 ? 'has' : 'have'} the editing panel open on this book (seen ${seen}).`
}

/** A failed snapshot call in words; before 055 it says which migration to run. */
export const snapshotProblem = (e: unknown) => {
  const msg = (e as { message?: string })?.message ?? 'Could not save.'
  return /book_snapshot|book_panel|schema cache|does not exist/i.test(msg)
    ? `${msg} Snapshots need migration 055 (055_book_snapshots.sql) in the Supabase SQL Editor.`
    : msg
}
