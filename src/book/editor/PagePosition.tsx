import { useEffect, useMemo, useState } from 'react'
import { format, parse } from 'date-fns'
import type { ItemView } from '../model'
import type { Pagination } from '../paginate'
import { isMoved, moveItem, moveTargetBy, moveToDay, orderItemOf, resetToDateOrder, undoMoves, type KeyMove } from '../reorder'
import { itemLabel } from './baseline'
import { Section, smallButton } from './parts'
import type { ItemDraft } from './useItemDraft'

const UNDO_MS = 8000
const START = '__start'

const dayText = (day: string) => format(parse(day, 'yyyy-MM-dd', new Date()), 'EEE, MMM d, yyyy')
const pagesText = (pages: number[] | undefined) =>
  !pages || pages.length === 0 ? null : pages.length === 1 ? `page ${pages[0]}` : `pages ${pages[0]} to ${pages[pages.length - 1]}`

type Note = { text: string; tone: 'info' | 'error' }

/**
 * "Position in the book" in the preview panel: Move earlier and Move later
 * (past the next printed item, like Review's Move up and Move down), Move
 * to... (after a chosen page, or to a day: after that day's pages, its own
 * day back in date order), the Moved marker with Reset to date order, and
 * the trip note when a move splits a trip. The same rules as Review's
 * reordering (src/book/reorder.ts); a move writes sort_key alone, through
 * the draft (writeKeys), so Revert page edits puts the order back. The
 * caller follows the moved item's first page (onMoved).
 */
export function PagePosition({
  itemId,
  views,
  pagination,
  draft,
  onMoved,
}: {
  itemId: string
  /** Every item of the book, in book order. */
  views: ItemView[]
  pagination: Pagination | null
  draft: ItemDraft
  /** This item now has this sort_key (shown at once, before the save ends). */
  onMoved: (itemId: string, key: number) => void
}) {
  const order = useMemo(() => views.map((v) => orderItemOf(v.item, v.entry.entry_date)), [views])
  const self = order.find((o) => o.id === itemId)
  // What prints, in book order (a skipped item keeps its place among them).
  const shown = useMemo(() => views.filter((v) => v.item.included || v.item.id === itemId), [views, itemId])
  const k = shown.findIndex((v) => v.item.id === itemId)
  const view = shown[k]
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const [undo, setUndo] = useState<{ message: string; back: KeyMove[] } | null>(null)
  const [picking, setPicking] = useState<{ mode: 'page' | 'day'; value: string } | null>(null)
  useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(null), UNDO_MS)
    return () => clearTimeout(t)
  }, [undo])

  const days = useMemo(() => {
    const set = new Set(shown.map((v) => orderItemOf(v.item, v.entry.entry_date).date).filter((d): d is string => !!d))
    return [...set].sort()
  }, [shown])

  if (!self || !view) return null
  const moved = isMoved(self)
  const pagesOf = (id: string) => pagination?.pagesByItem.get(id)
  const labelOf = (v: ItemView) => itemLabel(v.item, v.entry.entry_date)
  const prev = shown[k - 1]
  const next = shown[k + 1]
  const tripRepeat = pagination?.tripRepeats.get(itemId) ?? null
  const where = pagesText(pagesOf(itemId))

  /** Saves the keys; the spread follows this item. With `message`, offers Undo. */
  const write = async (moves: KeyMove[] | null, message: string | null) => {
    if (moves === null) {
      setNote({ text: 'Could not find room to move it there. Try a nearby spot.', tone: 'error' })
      return
    }
    if (moves.length === 0) {
      setNote({ text: 'It is already there.', tone: 'info' })
      return
    }
    setNote(null)
    setUndo(null)
    const back = undoMoves(order, moves)
    const mine = moves.find((m) => m.id === itemId)
    setBusy(true)
    try {
      const saving = draft.writeKeys(moves)
      if (mine) onMoved(itemId, mine.sort_key)
      await saving
      if (message) setUndo({ message, back })
      setPicking(null)
    } catch (e) {
      setNote({ text: `Could not save the move: ${(e as Error).message}`, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const by = (dir: -1 | 1) => {
    const target = moveTargetBy(
      shown.map((v) => v.item.id),
      itemId,
      dir,
    )
    if (target) void write(moveItem(order, itemId, target), dir < 0 ? 'Moved earlier.' : 'Moved later.')
  }
  const apply = () => {
    if (!picking || !picking.value) return
    if (picking.mode === 'day') {
      void write(moveToDay(order, itemId, picking.value), picking.value === self.date ? 'Back in date order.' : `Moved to ${dayText(picking.value)}.`)
      return
    }
    const target = picking.value === START ? { before: shown.find((v) => v.item.id !== itemId)?.item.id ?? '' } : { after: picking.value }
    void write(moveItem(order, itemId, target), 'Moved.')
  }

  const button = 'px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
  const others = shown.filter((v) => v.item.id !== itemId)

  return (
    <Section
      name="position"
      title="Position in the book"
      right={
        moved ? (
          <span className="inline-flex items-center gap-1.5" data-moved>
            <span
              className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border"
              style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
              title="Moved out of date order by hand"
            >
              Moved
            </span>
            <button
              onClick={() => void write(resetToDateOrder(order, [itemId]), 'Back in date order.')}
              disabled={busy}
              className="text-[11px] font-medium cursor-pointer hover:underline disabled:opacity-50"
              style={{ color: 'var(--accent)' }}
              data-move="reset"
            >
              Reset to date order
            </button>
          </span>
        ) : undefined
      }
    >
      <div data-position>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }} data-position-where>
          {view.item.included ? (where ? `On ${where}.` : 'Not placed yet.') : 'Skipped: it keeps this place and prints here when "In book" is on.'}
          {prev ? ` After: ${labelOf(prev)}.` : ' First in the book.'}
          {next ? ` Before: ${labelOf(next)}.` : ' Last in the book.'}
        </p>
        <div className="flex flex-wrap gap-2 mt-2">
          <button onClick={() => by(-1)} disabled={busy || k <= 0} className={button} style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 32 }} data-move="earlier">
            Move earlier
          </button>
          <button
            onClick={() => by(1)}
            disabled={busy || k >= shown.length - 1}
            className={button}
            style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 32 }}
            data-move="later"
          >
            Move later
          </button>
          <button
            onClick={() => setPicking(picking ? null : { mode: 'page', value: '' })}
            disabled={busy || others.length === 0}
            className={button}
            style={{ borderColor: picking ? 'var(--accent)' : 'var(--border-card)', color: 'var(--text-primary)', minHeight: 32 }}
            aria-expanded={!!picking}
            data-move="to"
          >
            Move to...
          </button>
        </div>

        {picking && (
          <div className="mt-2.5 p-2.5 rounded-lg border space-y-2" style={{ borderColor: 'var(--border-card)' }} data-move-picker>
            <div className="flex gap-4 text-sm">
              {(['page', 'day'] as const).map((mode) => (
                <label key={mode} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name={`move-mode-${itemId}`}
                    checked={picking.mode === mode}
                    onChange={() => setPicking({ mode, value: '' })}
                    style={{ accentColor: 'var(--accent)' }}
                    data-move-mode={mode}
                  />
                  {mode === 'page' ? 'After a page' : 'To a day'}
                </label>
              ))}
            </div>
            <select
              value={picking.value}
              onChange={(e) => setPicking({ ...picking, value: e.target.value })}
              className="w-full px-2 py-1.5 rounded-lg border text-sm"
              style={{ backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
              aria-label={picking.mode === 'page' ? 'Move it after this page' : 'Move it to this day'}
              data-move-select
            >
              <option value="">{picking.mode === 'page' ? 'Choose a page...' : 'Choose a day...'}</option>
              {picking.mode === 'page' ? (
                <>
                  {k > 0 && <option value={START}>At the start of the book</option>}
                  {others.map((v) => {
                    const p = pagesText(pagesOf(v.item.id))
                    return (
                      <option key={v.item.id} value={v.item.id}>
                        After {p ? `${p} (${labelOf(v)})` : labelOf(v)}
                        {v === prev ? ', where it is now' : ''}
                      </option>
                    )
                  })}
                </>
              ) : (
                days.map((d) => (
                  <option key={d} value={d}>
                    {dayText(d)}
                    {d === self.date ? ' (its own day: date order)' : ''}
                  </option>
                ))
              )}
            </select>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {picking.mode === 'page'
                ? 'It goes after that page, before whatever comes next.'
                : view.item.kind === 'custom'
                  ? "It goes after that day's pages. Its own date does not change."
                  : "It goes after that day's pages. Its own day puts it back in date order."}
            </p>
            <div className="flex gap-2">
              <button
                onClick={apply}
                disabled={busy || !picking.value}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)' }}
                data-move="apply"
              >
                Move here
              </button>
              <button onClick={() => setPicking(null)} className={smallButton} style={{ borderColor: 'var(--border-card)' }} data-move="cancel">
                Cancel
              </button>
            </div>
          </div>
        )}

        {tripRepeat && (
          <p className="text-[11px] mt-2" style={{ color: 'var(--text-secondary)' }} data-trip-repeat>
            The trip "{tripRepeat}" starts again here, so its opener prints again: a page moved out of the trip splits it.
          </p>
        )}
        {undo && (
          <p className="text-[11px] mt-2 flex items-center gap-2" style={{ color: 'var(--text-secondary)' }} data-move-undo>
            {undo.message}
            <button
              onClick={() => {
                const u = undo
                setUndo(null)
                void write(u.back, null)
              }}
              disabled={busy}
              className="font-medium cursor-pointer hover:underline disabled:opacity-50"
              style={{ color: 'var(--accent)' }}
              data-move="undo"
            >
              Undo
            </button>
          </p>
        )}
        {note && (
          <p className="text-[11px] mt-2" style={{ color: note.tone === 'error' ? '#B23A35' : 'var(--text-secondary)' }} data-move-note>
            {note.text}
          </p>
        )}
        <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
          Chapter openers still start on a right page and the page count stays even; Revert page edits puts the order back.
        </p>
      </div>
    </Section>
  )
}
