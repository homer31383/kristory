import { useMemo, useState } from 'react'
import { useUpdateBookItems } from '../../hooks/useBooks'
import { itemName } from '../checks'
import { MIX_DEFAULT, changeWords, clampRun, planMix } from '../mixColors'
import type { MasterParts } from '../versions'
import type { PanelUndo } from './panelUndo'

const TAP = 44
const muted = { color: 'var(--text-secondary)' }
const card = { background: 'var(--bg-card)', border: '1px solid var(--border-card)' }
const button = 'px-3 rounded-lg border text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
const buttonStyle = { minHeight: TAP, borderColor: 'var(--border-card)', color: 'var(--text-primary)', background: 'var(--bg-card)' }
const primary = { minHeight: TAP, borderColor: 'var(--accent)', color: '#fff', background: 'var(--accent)' }

/**
 * Mix up the colors (056, src/book/mixColors.ts), from Book check: how many
 * white pages may print in a row (4 by default), what it would change (page
 * by page, with Go to page), the runs it cannot break, then Accept or Cancel.
 * Accept writes the items' page_colors (suggestions are marked `mix`, so a
 * later run may change them; colors picked by hand never) with an 8 second
 * Undo outside the panel. Nothing is written before Accept. The master only.
 */
export function MixColorsPanel({
  bookId,
  master,
  onGo,
  onUndoable,
  onDone,
}: {
  bookId: string
  master: MasterParts | null
  onGo: (page: number) => void
  onUndoable: (undo: PanelUndo) => void
  /** Back to Book check (Cancel, or after Accept). */
  onDone: () => void
}) {
  const [n, setN] = useState(MIX_DEFAULT)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const updateItems = useUpdateBookItems(bookId)
  const plan = useMemo(() => (master ? planMix(master.pagination, master.items, n) : null), [master, n])
  const viewById = useMemo(() => new Map((master?.views ?? []).map((v) => [v.item.id, v])), [master])
  if (!master || !plan) return <p className="text-xs" style={muted}>Laying out the book...</p>

  const accept = async () => {
    setBusy(true)
    setError(null)
    const done: typeof plan.writes = []
    try {
      for (const w of plan.writes) {
        await updateItems.mutateAsync({ ids: [w.itemId], patch: { page_colors: w.after } })
        done.push(w)
      }
    } catch (e) {
      setError(`Only ${done.length} of ${plan.writes.length} saved: ${(e as { message?: string })?.message ?? 'the save failed'}. Undo puts those back.`)
    }
    setBusy(false)
    if (done.length > 0) {
      onUndoable({
        message: `Colors mixed: ${plan.changes.length} page${plan.changes.length === 1 ? '' : 's'}.`,
        run: ({ draft, editingId }) => {
          for (const w of [...done].reverse()) {
            if (editingId === w.itemId && draft.current) draft.edit((f) => ({ ...f, page_colors: w.before }))
            else draft.updateItems.mutate({ ids: [w.itemId], patch: { page_colors: w.before } })
          }
        },
      })
    }
    if (done.length === plan.writes.length) onDone()
  }

  return (
    <div className="space-y-3" data-panel-mix>
      <p className="text-xs" style={muted}>
        Suggests a color for pages so no more than this many white pages print in a row. It never changes a page whose color or layout was picked by hand. Nothing changes until Accept.
      </p>
      <div className="flex items-center gap-2" data-mix-run>
        <span className="text-sm flex-1" style={{ color: 'var(--text-primary)' }}>
          White pages in a row, at most
        </span>
        <button className={button} style={{ ...buttonStyle, minWidth: TAP }} onClick={() => setN((x) => clampRun(x - 1))} aria-label="Fewer" disabled={n <= 1}>
          -
        </button>
        <input
          type="number"
          min={1}
          max={20}
          value={n}
          onChange={(e) => setN(clampRun(Number(e.target.value)))}
          className="w-14 text-center rounded-lg border text-sm"
          style={{ minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--input-bg)', color: 'var(--text-primary)' }}
          aria-label="White pages in a row, at most"
          data-mix-n
        />
        <button className={button} style={{ ...buttonStyle, minWidth: TAP }} onClick={() => setN((x) => clampRun(x + 1))} aria-label="More" disabled={n >= 20}>
          +
        </button>
      </div>

      <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }} data-mix-summary>
        {plan.changes.length === 0
          ? `Nothing to change: no more than ${n} white page${n === 1 ? '' : 's'} print in a row${plan.stuck.length ? ' where a page could change' : ''}.`
          : `Changes ${plan.changes.length} page${plan.changes.length === 1 ? '' : 's'}:`}
      </p>
      {plan.changes.length > 0 && (
        <ul className="space-y-1.5" data-mix-changes>
          {plan.changes.map((c) => (
            <li key={c.page} className="rounded-lg p-2 flex items-center gap-2" style={card} data-mix-change={c.page}>
              <div className="min-w-0 flex-1 text-xs">
                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  Page {c.page} · {itemName(viewById.get(c.itemId))}
                </div>
                <div style={muted}>{changeWords(c)}</div>
              </div>
              <button className={`${button} text-xs flex-shrink-0`} style={buttonStyle} onClick={() => onGo(c.page)} data-mix-go={c.page}>
                Go
              </button>
            </li>
          ))}
        </ul>
      )}
      {plan.stuck.length > 0 && (
        <div className="text-[11px]" style={muted} data-mix-stuck>
          {plan.stuck.map((s) => (
            <p key={s.from}>
              Pages {s.from} to {s.to} stay white: every page there has its color or layout picked by hand, or is a title, dedication or blank page.
            </p>
          ))}
        </div>
      )}
      {error && (
        <p className="text-xs" style={{ color: '#B3261E' }} data-mix-error>
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button className={`${button} flex-1`} style={primary} onClick={accept} disabled={busy || plan.writes.length === 0} data-mix-accept>
          {busy ? 'Saving...' : plan.changes.length ? `Accept (${plan.changes.length})` : 'Accept'}
        </button>
        <button className={`${button} flex-1`} style={buttonStyle} onClick={onDone} disabled={busy} data-mix-cancel>
          Cancel
        </button>
      </div>
    </div>
  )
}
