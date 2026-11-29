import type { CoverData } from '../layouts'
import type { ItemView } from '../model'
import type { BookPage } from '../paginate'
import { ScaledPage } from '../ScaledPage'
import { addBackPage, canLeaveOut, canLeaveOutAgain, leaveFieldsOf, leaveItIn, leaveKind, leaveOutAgain, leaveOutPage, type LeaveFields } from '../leaveOut'
import { Section } from './parts'
import { undoFields, type PanelUndo } from './panelUndo'
import type { ItemDraft } from './useItemDraft'

const THUMB = 96

const button = 'px-3 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'

/**
 * "Pages" in the edit panel (050): the item's pages in order, the ones on
 * screen outlined, each with Leave out or Add back. A page left out is laid
 * out in its place and not printed; the pages after it close up, and it is
 * listed in the Left out area at the end of the Preview. The last page that
 * prints offers "Leave out the whole entry" (Include off) instead. Every
 * change saves at once with an 8 second Undo (outside the panel), and
 * Revert page edits covers it. Only book_items is written.
 */
export function LeavePages({
  itemId,
  draft,
  view,
  pages,
  cover,
  onScreen,
  custom,
  onShowPage,
  onUndoable,
}: {
  itemId: string
  draft: ItemDraft
  view: ItemView
  /** The item's pages in order, printed and left out. */
  pages: BookPage[]
  cover: CoverData
  /** Page numbers on the spread shown now. */
  onScreen: number[]
  custom: boolean
  /** Turns the spread to a printed page. */
  onShowPage?: (pageNo: number) => void
  onUndoable: (undo: PanelUndo) => void
}) {
  const current = draft.current
  if (!current || pages.length === 0) return null
  const what = custom ? 'page' : 'entry'
  const texts = view.sections.map((s) => ({ id: s.section.id, text: s.text }))
  const outCount = pages.filter((p) => p.leftOut).length

  const apply = (next: LeaveFields | null, message: string) => {
    if (!next) return
    const before = leaveFieldsOf(current)
    void draft.commit((f) => ({ ...f, ...next })).catch(() => {})
    onUndoable(undoFields(itemId, before, message))
  }
  const leaveWhole = () => {
    draft.setFlag({ included: false })
    onUndoable({
      message: `The whole ${what} is left out.`,
      run: ({ draft: d, editingId }) => {
        if (editingId === itemId) d.setFlag({ included: true })
        else d.updateItems.mutate({ ids: [itemId], patch: { included: true } })
      },
    })
  }
  const kindLabel = (p: BookPage) => (leaveKind(p) === 'photos' ? 'Photo page' : p.quiet ? 'Shared page' : 'Text page')
  const lost = view.leftOut.lost

  return (
    <Section title="Pages" name="pages">
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-secondary)' }}>
        {outCount > 0
          ? `${outCount} of ${pages.length} page${pages.length === 1 ? '' : 's'} left out. Left-out pages are not printed and are listed in Left out at the end of the Preview.`
          : `Leave out a page to keep it out of the printed book without leaving out the whole ${what}. The pages after it close up.`}
      </p>
      {lost.map((i) => {
        const r = current.left_out[i]
        const snippet = (r?.from ?? r?.to)?.snippet.trim()
        const again = canLeaveOutAgain(leaveFieldsOf(current), texts, pages, i)
        return (
          <div
            key={`lost-${i}`}
            className="flex flex-wrap items-center gap-2 text-[11px] px-2 py-1.5 mb-2 rounded-lg"
            style={{ backgroundColor: 'rgba(224,80,74,0.1)', color: '#B23A35' }}
            data-leftout-lost={i}
          >
            <span className="flex-1 min-w-[12rem]">
              Left-out page lost its place: the text it was at{snippet ? ` ("${snippet}...")` : ''} changed, so it prints for now.
            </span>
            <button className={button} style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 44 }} onClick={() => apply(leaveItIn(leaveFieldsOf(current), i), 'The page is back in the book.')}>
              Leave it in
            </button>
            <button
              className={button}
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 44 }}
              disabled={!again}
              title={again ? 'Leave out the page that now starts where it started' : 'No page starts there now'}
              onClick={() => apply(leaveOutAgain(leaveFieldsOf(current), texts, pages, i), 'Page left out again.')}
            >
              Leave out again
            </button>
          </div>
        )
      })}
      <div className="flex flex-wrap gap-3" data-leave-pages>
        {pages.map((p, i) => {
          const shown = !p.leftOut && onScreen.includes(p.number)
          const can = canLeaveOut(pages, i, custom)
          const lastPrinted = !p.leftOut && !can.ok && pages.filter((q) => !q.leftOut).length <= 1
          return (
            <div key={`${i}-${p.number}`} className="flex flex-col items-center gap-1.5" style={{ width: THUMB + 8 }} data-leave-page={i} data-left-out={p.leftOut ? 'true' : undefined}>
              <button
                onClick={() => !p.leftOut && onShowPage?.(p.number)}
                className="rounded-md"
                style={{ outline: shown ? '3px solid #D4A24C' : 'none', outlineOffset: 2, opacity: p.leftOut ? 0.45 : 1, cursor: p.leftOut || !onShowPage ? 'default' : 'pointer' }}
                aria-label={p.leftOut ? `${kindLabel(p)}, left out` : `Show page ${p.number}`}
                aria-current={shown ? 'page' : undefined}
              >
                <ScaledPage page={p} cover={cover} size={THUMB} />
              </button>
              <div className="text-[11px] text-center leading-tight" style={{ color: p.leftOut ? '#B23A35' : 'var(--text-secondary)' }}>
                {p.leftOut ? 'Left out' : `Page ${p.number}`}
                <br />
                <span style={{ color: 'var(--text-muted)' }}>{kindLabel(p)}</span>
              </div>
              {p.leftOut ? (
                <button
                  className={button}
                  style={{ borderColor: 'var(--accent)', color: 'var(--accent)', minHeight: 44, width: '100%' }}
                  onClick={() => apply(addBackPage(leaveFieldsOf(current), texts, pages, i), 'Page added back.')}
                  data-add-back
                >
                  Add back
                </button>
              ) : can.ok ? (
                <button
                  className={button}
                  style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 44, width: '100%' }}
                  onClick={() => apply(leaveOutPage(leaveFieldsOf(current), texts, pages, i), 'Page left out.')}
                  data-leave-out
                >
                  Leave out
                </button>
              ) : lastPrinted && current && draft.saved?.included ? (
                <button
                  className={button}
                  style={{ borderColor: 'var(--border-card)', color: '#B23A35', minHeight: 44, width: '100%' }}
                  onClick={leaveWhole}
                  title={can.reason}
                  data-leave-whole
                >
                  Leave out the whole {what}
                </button>
              ) : (
                <span className="text-[10px] text-center" style={{ color: 'var(--text-muted)' }}>
                  {can.reason}
                </span>
              )}
            </div>
          )
        })}
      </div>
    </Section>
  )
}
