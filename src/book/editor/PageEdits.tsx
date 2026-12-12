import { useMemo } from 'react'
import { useKristoryUsers } from '../../hooks/useBooks'
import { useUser } from '../../hooks/useUser'
import { changeLabels, conflictLines, itemLabel, type Conflict } from './baseline'
import type { PageEdits } from './usePageEdits'
import type { BookItem } from '../../types'

const button = 'flex-1 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'

/**
 * Accept page edits and Revert page edits (src/book/editor/usePageEdits.ts):
 * pinned at the bottom of the panel (docked and expanded) or in its header
 * (the phone's half sheet). Both are disabled until the page differs from
 * how it was when the panel opened on it. Revert first asks, in the panel,
 * listing what goes back on each item and, in a warning, anything someone
 * else saved since that it would undo.
 */
export function PageEditsBar({
  edits,
  placement,
  panelItemId,
  entryDateOf,
}: {
  edits: PageEdits
  placement: 'header' | 'footer'
  /** The item open in the panel ("This page" in the question). */
  panelItemId: string
  entryDateOf: (entryId: string | null) => string | null
}) {
  const { data: users = [] } = useKristoryUsers()
  const { user } = useUser()
  const nameOf = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users])
  const { edited, busy, ask, note } = edits
  const labelOf = (row: BookItem) => (row.id === panelItemId ? 'This page' : itemLabel(row, entryDateOf(row.entry_id)))

  const question = ask && (
    <div
      data-revert-question
      className="rounded-xl border p-3 text-xs space-y-2"
      style={{
        borderColor: 'var(--border-card)',
        backgroundColor: 'var(--bg-card)',
        maxHeight: placement === 'header' ? '34dvh' : '45vh',
        overflowY: 'auto',
      }}
    >
      <p className="text-sm font-semibold">Revert page edits?</p>
      <p style={{ color: 'var(--text-secondary)' }}>Puts this page back as it was when you opened it. Only the book changes, never the journal.</p>
      {ask.again && (
        <p data-revert-again style={{ color: '#9A6B12' }}>
          Something was saved while this question was open. Check the list again.
        </p>
      )}
      <p className="font-medium">Undoes these changes since you opened it:</p>
      <ul className="space-y-1">
        {ask.plan.changes.map((c) => (
          <li key={c.id} data-revert-change={c.id}>
            <strong>{labelOf(c.row)}</strong>:{' '}
            {c.remade ? 'deleted by a move or merge, made again' : changeLabels(c.fields, c.photos, c.leftOut ?? null, c.combine ?? null, c.colors ?? null, c.sizes ?? null).join(', ')}
          </li>
        ))}
        {ask.plan.gone.map((row) => (
          <li key={row.id} style={{ color: 'var(--text-secondary)' }}>
            <strong>{labelOf(row)}</strong>: deleted by someone else since, left as it is.
          </li>
        ))}
      </ul>
      {ask.plan.conflicts.length > 0 && <ConflictWarning conflicts={ask.plan.conflicts} labelOf={labelOf} rows={ask.plan.changes.map((c) => c.row)} nameOf={nameOf} me={user?.id ?? null} />}
      <div className="flex gap-2 pt-1">
        <button
          data-page-edits="confirm"
          onClick={edits.confirm}
          disabled={!!busy}
          className={button}
          style={{ backgroundColor: '#B23A35', color: '#fff' }}
        >
          {busy === 'reverting' ? 'Reverting...' : ask.plan.conflicts.length ? 'Revert anyway' : 'Revert'}
        </button>
        <button data-page-edits="cancel" onClick={edits.cancel} disabled={busy === 'reverting'} className={button} style={{ border: '1px solid var(--border-card)' }}>
          Cancel
        </button>
      </div>
    </div>
  )

  const buttons = (
    <div className="flex gap-2">
      <button
        data-page-edits="accept"
        onClick={edits.accept}
        disabled={!edited || !!busy || !!ask}
        className={button}
        style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
        title="Keep these edits: they become the page as opened, and the page is marked Done"
      >
        {busy === 'accepting' ? 'Accepting...' : 'Accept page edits'}
      </button>
      <button
        data-page-edits="revert"
        onClick={edits.start}
        disabled={!edited || !!busy || !!ask}
        className={button}
        style={{ border: '1px solid var(--border-card)' }}
        title="Put this page back as it was when you opened it"
      >
        {busy === 'reading' ? 'Checking...' : 'Revert page edits'}
      </button>
    </div>
  )

  const noteRow = note && (
    <p data-page-edits-note className="text-[11px] flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
      <span className="flex-1">{note}</span>
      <button onClick={edits.clearNote} className="underline cursor-pointer">
        OK
      </button>
    </p>
  )

  if (placement === 'header') {
    return (
      <div data-page-edits-bar="header" className="px-4 pb-2 space-y-2">
        {buttons}
        {noteRow}
        {question}
      </div>
    )
  }
  return (
    <div data-page-edits-bar="footer" className="px-4 py-2.5 border-t space-y-2" style={{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-page)' }}>
      {question}
      {noteRow}
      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        {edited ? 'Changed since you opened this page.' : 'No changes since you opened this page.'}
      </p>
      {buttons}
    </div>
  )
}

/** What Revert would also undo: changes someone else saved after the page was opened, per item. */
function ConflictWarning({
  conflicts,
  rows,
  labelOf,
  nameOf,
  me,
}: {
  conflicts: Conflict[]
  rows: BookItem[]
  labelOf: (row: BookItem) => string
  nameOf: Map<string, string>
  me: string | null
}) {
  const ids = [...new Set(conflicts.map((c) => c.id))]
  return (
    <div data-revert-conflicts className="rounded-lg p-2 space-y-1.5" style={{ backgroundColor: '#FFF4DC', color: '#6B4A0E', border: '1px solid #F0C987' }}>
      {ids.map((id) => {
        const list = conflicts.filter((c) => c.id === id)
        const by = list[0].by
        const row = rows.find((r) => r.id === id)
        const where = row ? labelOf(row) : 'This page'
        const who = by && by === me ? `${where} was changed on another screen` : `${(by && nameOf.get(by)) || 'Someone'} changed ${where === 'This page' ? 'this page' : where}`
        return (
          <div key={id} data-revert-conflict={id}>
            <p>
              <strong>{who} after you opened it.</strong> Reverting also undoes:
            </p>
            <ul className="list-disc pl-4">
              {conflictLines(list).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
