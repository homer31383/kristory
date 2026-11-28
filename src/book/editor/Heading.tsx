import type { BookItem } from '../../types'
import {
  headingView,
  journalDateText,
  keepHeading,
  revertDate,
  revertTitle,
  setDateLine,
  setHideDate,
  setTitle,
  takeJournalHeading,
  type HeadingFields,
} from '../heading'
import { Section, smallButton } from './parts'
import { EditedTag } from './TextCopy'

type Fields = HeadingFields & Partial<BookItem>
type Change = <T extends Fields>(f: T) => T

/**
 * "Heading" in the preview panel, for journal entries (045): a book-only
 * title and date line, Hide date, the two Reverts and, when the journal's
 * date moved after the heading was edited, Keep mine or Take the journal's.
 * Typing autosaves with the draft; the other actions save at once. Every
 * change is a book_items column; the journal is never written.
 */
export function HeadingEditor({
  value,
  entryDate,
  onEdit,
  onCommit,
}: {
  value: HeadingFields
  entryDate: string
  /** A typed change (autosaved with the draft). */
  onEdit: (fn: Change) => void
  /** Saved at once. */
  onCommit: (fn: Change) => void
}) {
  const view = headingView(value, entryDate)
  const seed = journalDateText(entryDate)
  const input = 'w-full px-3 py-2 rounded-lg border text-sm'
  const inputStyle = { backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }
  const label = 'block text-xs font-semibold mb-1'

  return (
    <Section title="Heading" name="heading">
      <div className="space-y-3" data-heading>
        {view.edited && (
          <div className="flex items-center gap-2">
            <EditedTag />
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              The journal is not changed.
            </span>
          </div>
        )}
        {view.changed && (
          <div className="text-xs px-3 py-2 rounded-lg space-y-2" style={{ backgroundColor: 'rgba(224,80,74,0.1)', color: '#B23A35' }} data-heading-changed>
            <p>
              <strong>Journal changed since you edited.</strong> This entry's date in the journal is now {seed}, after you edited its heading for
              the book.
            </p>
            <div className="flex flex-wrap gap-2">
              <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => onCommit((f) => keepHeading(f, entryDate))}>
                Keep mine
              </button>
              <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => onCommit((f) => takeJournalHeading(f))}>
                Take the journal's
              </button>
            </div>
          </div>
        )}

        <div>
          <label className={label} style={{ color: 'var(--text-secondary)' }} htmlFor="book-heading-title">
            Title
          </label>
          <input
            spellCheck
            lang="en-US"
            id="book-heading-title"
            value={value.heading_title ?? ''}
            onChange={(e) => {
              const v = e.target.value
              onEdit((f) => setTitle(f, v, entryDate))
            }}
            placeholder="No title: journal entries don't have one. Type one for the book."
            className={input}
            style={inputStyle}
          />
          <div className="flex items-center gap-2 mt-1">
            <span className="text-[11px] flex-1" style={{ color: 'var(--text-muted)' }}>
              Printed large in the date's place, with the date line beside it. Empty: no title.
            </span>
            {value.heading_title != null && (
              <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => onCommit((f) => revertTitle(f, entryDate))}>
                Revert to journal title
              </button>
            )}
          </div>
        </div>

        <div>
          <label className={label} style={{ color: 'var(--text-secondary)' }} htmlFor="book-heading-date">
            Date line
          </label>
          <input
            spellCheck
            lang="en-US"
            id="book-heading-date"
            value={value.heading_date ?? seed}
            onChange={(e) => {
              const v = e.target.value
              onEdit((f) => setDateLine(f, v, entryDate))
            }}
            disabled={value.heading_hide_date}
            className={input}
            style={{ ...inputStyle, opacity: value.heading_hide_date ? 0.5 : 1 }}
          />
          <div className="flex flex-wrap items-center gap-3 mt-1">
            <label className="flex items-center gap-1.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={value.heading_hide_date}
                onChange={(e) => {
                  const hide = e.target.checked
                  onEdit((f) => setHideDate(f, hide, entryDate))
                }}
                style={{ accentColor: 'var(--accent)' }}
              />
              Hide date
            </label>
            <span className="text-[11px] flex-1" style={{ color: 'var(--text-muted)' }}>
              Write your own, like "Our first week home" or "Summer 2026".
            </span>
            {(value.heading_date != null || value.heading_hide_date) && (
              <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => onCommit((f) => revertDate(f, entryDate))}>
                Revert to journal date
              </button>
            )}
          </div>
        </div>
      </div>
    </Section>
  )
}
