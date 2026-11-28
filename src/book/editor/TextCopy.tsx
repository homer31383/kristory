import { useState } from 'react'
import RichTextEditor from '../../components/RichTextEditor'
import { sanitizeHtml } from '../../lib/helpers'
import type { ItemSectionView } from '../model'
import { cleanCopyHtml, tokensToHtml } from '../textCopy'
import { smallButton } from './parts'

/**
 * Book-only text copies in the preview panel (042). These components only
 * call back with HTML; the panel saves through the item draft, which writes
 * book_items alone. The journal is never written.
 */

const tag = { backgroundColor: 'rgba(107,92,165,0.12)', color: 'var(--accent)' }
const proseClass = 'text-sm leading-relaxed [&_p]:mb-2 [&_p:last-child]:mb-0'
const prose = { fontFamily: 'Lora, Georgia, serif', color: 'var(--text-primary)' }

export function EditedTag() {
  return (
    <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded" style={tag}>
      Edited for book
    </span>
  )
}

/** The rich text editor for one section, seeded with the text as the book prints it now. */
export function CopyEditor({
  view,
  onSave,
  onCancel,
}: {
  view: ItemSectionView
  onSave: (html: string) => Promise<void> | void
  onCancel: () => void
}) {
  // Hidden passages are already gone from view.tokens; a copy is used as is.
  const [seed] = useState(() => view.copy?.html ?? tokensToHtml(view.tokens))
  const [html, setHtml] = useState(seed)
  const [busy, setBusy] = useState(false)
  const clean = cleanCopyHtml(html)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          Edit text{view.name ? `: ${view.name}` : ''}
        </h3>
        {view.copy && <EditedTag />}
      </div>
      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        This text is printed in this book only. The journal is not changed. Paragraphs, bold and italic.
      </p>
      <div className="rounded-lg border p-2" style={{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-page)', ...prose }}>
        <RichTextEditor content={seed} placeholder="The text for this book" onChange={setHtml} />
      </div>
      {!clean && (
        <p className="text-[11px]" style={{ color: '#B23A35' }}>
          The text is empty. Write something, or cancel and use Revert to journal text.
        </p>
      )}
      <div className="flex gap-2 sticky bottom-0 py-2" style={{ backgroundColor: 'var(--bg-card)' }}>
        <button
          className="text-sm px-4 py-2 rounded-full font-medium disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
          disabled={!clean || busy}
          onClick={async () => {
            if (!clean) return
            setBusy(true)
            try {
              await onSave(clean)
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Saving...' : 'Save for book'}
        </button>
        <button className="text-sm px-4 py-2 rounded-full border" style={{ borderColor: 'var(--border-card)' }} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/** The book's copy and the journal's text side by side. */
export function CopyCompare({ view }: { view: ItemSectionView }) {
  return (
    <div className="grid grid-cols-2 gap-3 mt-2" data-compare>
      <div className="min-w-0">
        <div className="text-[10px] font-semibold uppercase tracking-wide mb-1" style={{ color: 'var(--text-muted)' }}>
          In this book
        </div>
        <div className={proseClass} style={prose} dangerouslySetInnerHTML={{ __html: sanitizeHtml(view.copy?.html ?? '') }} />
      </div>
      <div className="min-w-0 pl-3 border-l" style={{ borderColor: 'var(--border-card)' }}>
        <div className="text-[10px] font-semibold uppercase tracking-wide mb-1" style={{ color: 'var(--text-muted)' }}>
          In the journal
        </div>
        <div className={proseClass} style={prose} dangerouslySetInnerHTML={{ __html: sanitizeHtml(view.section.content ?? '') }} />
      </div>
    </div>
  )
}

/** A section that prints a book-only copy: the tag, its text and its actions. */
export function CopySection({
  view,
  onEdit,
  onRevert,
  onKeep,
  onTakeJournal,
}: {
  view: ItemSectionView
  onEdit: () => void
  onRevert: () => void
  onKeep: () => void
  onTakeJournal: () => void
}) {
  const [compare, setCompare] = useState(false)
  const [confirmRevert, setConfirmRevert] = useState(false)
  const showCompare = compare || view.journalChanged
  return (
    <div data-section-id={view.section.id}>
      <div className="flex flex-wrap items-center gap-2 mb-1.5">
        {view.name && (
          <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {view.name}
          </span>
        )}
        <EditedTag />
      </div>
      {view.journalChanged && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] mb-1.5 px-2 py-1.5 rounded-lg" style={{ backgroundColor: 'rgba(224,80,74,0.1)', color: '#B23A35' }}>
          Journal changed since you edited. Compare the two below.
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={onKeep}>
            Keep mine
          </button>
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={onTakeJournal}>
            Take the journal's
          </button>
        </div>
      )}
      {showCompare ? (
        <CopyCompare view={view} />
      ) : (
        <div className={proseClass} style={prose} dangerouslySetInnerHTML={{ __html: sanitizeHtml(view.copy?.html ?? '') }} />
      )}
      <div className="flex flex-wrap gap-2 mt-2">
        <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={onEdit}>
          Edit text
        </button>
        {!view.journalChanged && (
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => setCompare(!compare)} aria-pressed={compare}>
            {compare ? 'Hide comparison' : 'Compare with journal'}
          </button>
        )}
        {confirmRevert ? (
          <>
            <button
              className={smallButton}
              style={{ borderColor: '#E0504A', color: '#B23A35' }}
              onClick={() => {
                setConfirmRevert(false)
                onRevert()
              }}
            >
              Revert: drop the book's text
            </button>
            <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => setConfirmRevert(false)}>
              Keep editing
            </button>
          </>
        ) : (
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => setConfirmRevert(true)}>
            Revert to journal text
          </button>
        )}
      </div>
      {confirmRevert && (
        <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
          The book prints the journal text again, with the passages you had hidden before.
        </p>
      )}
    </div>
  )
}
