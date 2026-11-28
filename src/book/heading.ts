import { format, parse } from 'date-fns'
import type { BookItem } from '../types'
import { hashText } from './text'

/**
 * Book-only heading overrides for journal entries (045). A journal entry's
 * printed heading comes only from its date (journal entries have no title):
 * "July 1" in script with the weekday beside it. In the book an entry can
 * have a title (printed in the date's place, with the date line small beside
 * it), its own date line ("Our first week home", "Summer 2026") or no date
 * (Hide date). The journal is never written; these are book_items columns.
 *
 * `heading_source_hash` is the hash of the journal's heading (its entry
 * date) when an override was made. When Change Entry Date moves the entry,
 * the hash no longer matches and the item shows "Journal changed since you
 * edited" until Keep mine (rebase) or Take the journal's (drop the
 * overrides).
 */

export type HeadingFields = Pick<BookItem, 'heading_title' | 'heading_date' | 'heading_hide_date' | 'heading_source_hash'>

export const NO_HEADING: HeadingFields = { heading_title: null, heading_date: null, heading_hide_date: false, heading_source_hash: null }

/** The journal's heading, hashed: its entry date. */
export const journalHeadingHash = (entryDate: string): string => hashText(`date:${entryDate}`)

/** The date as it prints under a title, used to seed the date line field. */
export function journalDateText(entryDate: string): string {
  if (!entryDate) return ''
  return format(parse(entryDate, 'yyyy-MM-dd', new Date()), 'MMMM d, yyyy')
}

export function hasHeadingOverride(f: Partial<HeadingFields>): boolean {
  return f.heading_title != null || f.heading_date != null || !!f.heading_hide_date
}

export interface HeadingView {
  /** The title the book prints, or null for none. */
  title: string | null
  /** null: the journal's date; '' prints no date; text replaces the date. */
  dateLine: string | null
  /** Some heading override exists ("Edited for book"). */
  edited: boolean
  /** The journal's heading (its date) changed after the override was made. */
  changed: boolean
}

export const PLAIN_HEADING: HeadingView = { title: null, dateLine: null, edited: false, changed: false }

/** What a journal entry's heading prints in the book. */
export function headingView(f: Partial<HeadingFields>, entryDate: string): HeadingView {
  const edited = hasHeadingOverride(f)
  return {
    title: f.heading_title?.trim() || null,
    dateLine: f.heading_hide_date ? '' : f.heading_date != null ? f.heading_date.trim() : null,
    edited,
    changed: edited && f.heading_source_hash !== journalHeadingHash(entryDate),
  }
}

/**
 * Applies a heading change and keeps the source hash right: recorded when
 * the first override is made, kept as it was while overrides remain (so a
 * change in the journal stays noticed), cleared when none is left.
 */
export function withHeading<T extends HeadingFields>(f: T, patch: Partial<HeadingFields>, entryDate: string): T {
  const next = { ...f, ...patch }
  const keep = hasHeadingOverride(f) && f.heading_source_hash
  next.heading_source_hash = hasHeadingOverride(next) ? (keep ? f.heading_source_hash : journalHeadingHash(entryDate)) : null
  return next
}

/** The title field: empty means no title, which is what the journal has. */
export function setTitle<T extends HeadingFields>(f: T, value: string, entryDate: string): T {
  return withHeading(f, { heading_title: value.trim() ? value : null }, entryDate)
}

export function revertTitle<T extends HeadingFields>(f: T, entryDate: string): T {
  return withHeading(f, { heading_title: null }, entryDate)
}

/** The date line field: the journal's own text (its seed) means no override; empty prints no date. */
export function setDateLine<T extends HeadingFields>(f: T, value: string, entryDate: string): T {
  return withHeading(f, { heading_date: value === journalDateText(entryDate) ? null : value }, entryDate)
}

export function setHideDate<T extends HeadingFields>(f: T, hide: boolean, entryDate: string): T {
  return withHeading(f, { heading_hide_date: hide }, entryDate)
}

export function revertDate<T extends HeadingFields>(f: T, entryDate: string): T {
  return withHeading(f, { heading_date: null, heading_hide_date: false }, entryDate)
}

/** "Keep mine": the overrides stay and are now based on the journal's current date. */
export function keepHeading<T extends HeadingFields>(f: T, entryDate: string): T {
  return { ...f, heading_source_hash: hasHeadingOverride(f) ? journalHeadingHash(entryDate) : null }
}

/** "Take the journal's": every heading override goes; the journal's date prints. */
export function takeJournalHeading<T extends HeadingFields>(f: T): T {
  return { ...f, ...NO_HEADING }
}
