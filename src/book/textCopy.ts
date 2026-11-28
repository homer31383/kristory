import { sanitizeHtml } from '../lib/helpers'
import type { BookHiddenRange, BookItem, BookTextCopy } from '../types'
import { hashText, runsToHtml, sectionRich, tokenRuns, visibleTokens, type RichText, type Token } from './text'

/**
 * Book-only text copies (042, `book_items.text_copy`). Every function here is
 * pure: it takes an item's `hidden_text` and `text_copy` and returns new
 * values for those two columns only. Nothing here reads or writes a journal
 * table; the journal section is only read (its plain text, for the hash).
 */

export type CopyFields = Pick<BookItem, 'hidden_text' | 'text_copy'>

export function copyFor(copies: BookTextCopy[] | null | undefined, sectionId: string): BookTextCopy | null {
  return (copies ?? []).find((c) => c.section_id === sectionId) ?? null
}

/** Paragraphs of visible words as p/br/strong/em HTML: the seed for "Edit text". */
export function tokensToHtml(tokens: Token[]): string {
  const paras: Token[][] = [[]]
  tokens.forEach((t, i) => {
    paras[paras.length - 1].push(t)
    if (t.ws === '\n\n' && i < tokens.length - 1) paras.push([])
  })
  return paras
    .filter((p) => p.length)
    .map((p) => {
      // The paragraph break itself is not part of the paragraph's text.
      const last = p[p.length - 1]
      const trimmed = [...p.slice(0, -1), { ...last, ws: '' }]
      return `<p>${runsToHtml(tokenRuns(trimmed)).replace(/\n/g, '<br>')}</p>`
    })
    .join('')
}

/** The text as the book prints it now (hidden passages left out), as HTML. */
export function seedHtml(rich: RichText, ranges: BookHiddenRange[]): string {
  return tokensToHtml(visibleTokens(rich, ranges))
}

/** Same tags the book renders; null when nothing is left. */
export function cleanCopyHtml(html: string): string | null {
  const clean = sanitizeHtml(html)
  return sectionRich(clean).text ? clean : null
}

/**
 * Saves `html` as the book's text for one section. The section's hidden
 * ranges stay in `hidden_text`, untouched and unused while the copy exists
 * (the copy already leaves those passages out); the first save also keeps a
 * snapshot of them in `hidden_before` and records the journal text's hash.
 * A later save only replaces the HTML.
 */
export function saveCopy(
  f: CopyFields,
  sectionId: string,
  html: string,
  journalText: string,
  userId: string | null,
  now: string,
): CopyFields {
  const existing = copyFor(f.text_copy, sectionId)
  const copy: BookTextCopy = existing
    ? { ...existing, html, updated_at: now, updated_by: userId }
    : {
        section_id: sectionId,
        html,
        source_hash: hashText(journalText),
        hidden_before: f.hidden_text.filter((r) => r.section_id === sectionId),
        updated_at: now,
        updated_by: userId,
      }
  return {
    hidden_text: f.hidden_text,
    text_copy: [...f.text_copy.filter((c) => c.section_id !== sectionId), copy],
  }
}

/**
 * Deletes the copy; the section's hidden passages are exactly the ones from
 * before the copy was made. Normally `hidden_text` still holds them as they
 * were and is returned as is (same array, same order). If that section's
 * ranges no longer match the snapshot, they are replaced by `hidden_before`
 * as stored: no snapping, no re-anchoring. Other sections are left alone.
 */
export function revertCopy(f: CopyFields, sectionId: string): CopyFields {
  const copy = copyFor(f.text_copy, sectionId)
  if (!copy) return f
  const current = f.hidden_text.filter((r) => r.section_id === sectionId)
  const intact = JSON.stringify(current) === JSON.stringify(copy.hidden_before)
  return {
    hidden_text: intact ? f.hidden_text : [...f.hidden_text.filter((r) => r.section_id !== sectionId), ...copy.hidden_before],
    text_copy: f.text_copy.filter((c) => c.section_id !== sectionId),
  }
}

/** "Keep mine": the copy stays and is now based on the journal's current text. */
export function keepCopy(f: CopyFields, sectionId: string, journalText: string, userId: string | null, now: string): CopyFields {
  return {
    hidden_text: f.hidden_text,
    text_copy: f.text_copy.map((c) =>
      c.section_id === sectionId ? { ...c, source_hash: hashText(journalText), updated_at: now, updated_by: userId } : c,
    ),
  }
}

/** "Take the journal's": the same as Revert (the journal's new text, with the earlier hidden passages). */
export const takeJournal = revertCopy

/** True when the journal text changed after the copy was made (or last kept). */
export function journalChangedSince(copy: BookTextCopy, journalText: string): boolean {
  return copy.source_hash !== hashText(journalText)
}
