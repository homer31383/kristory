import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useUpdateBook } from '../../hooks/useBooks'
import type { Book, BookFrontMatter } from '../../types'
import { Section } from './parts'
import type { PanelUndo } from './panelUndo'
import { PAGE_COLORS, type PageColor } from '../pageColor'
import { SIZE_RANGE, SIZE_STEP, baseSize, floorPercent } from '../textSize'
import { dedicationPercent, dedicationPx, frontMatterOf, ownSize, savesLine, storedFrontMatter, type FrontMatter, type FrontMatterState } from '../frontMatter'

const SAVE_MS = 400
const TAP = 44
const muted = { color: 'var(--text-muted)' }
const SWATCH: Record<PageColor, string> = { white: '#FFFFFF', pale: '#E3E8EE', mid: '#4F6A8F', navy: '#1F2A44' }

/**
 * "Title and dedication on one page" (061) in Book wording: the switch with
 * what it saves, the warning when the dedication is too long to share the
 * page (Step back, Use separate pages), the page's color and the
 * dedication's size there. A book setting every version shares: read only
 * while a version is shown. Saved at once to the query cache (the Preview
 * re-lays the book out) and to book_books.front_matter a moment later.
 */
export default function FrontMatterSection({
  book,
  state,
  shown,
  readOnly = false,
  onMaster,
  onUndoable,
}: {
  book: Book
  /** The master's front matter (pagination); missing: no dedication. */
  state?: FrontMatterState
  /** The version shown, when it is not the master. */
  shown?: { name: string; state?: FrontMatterState }
  readOnly?: boolean
  onMaster?: () => void
  onUndoable?: (undo: PanelUndo) => void
}) {
  const update = useUpdateBook()
  const queryClient = useQueryClient()
  const fm = frontMatterOf(book)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<BookFrontMatter | null>(null)
  const { mutate } = update

  const flush = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = pending.current
    pending.current = null
    if (next) mutate({ id: book.id, patch: { front_matter: next } })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => flush(), [])

  const write = (next: FrontMatter, now = false) => {
    const stored = storedFrontMatter(next)
    queryClient.setQueryData<Book>(['book', book.id], (b) => (b ? { ...b, front_matter: stored } : b))
    pending.current = stored
    if (timer.current) clearTimeout(timer.current)
    if (now) flush()
    else timer.current = setTimeout(flush, SAVE_MS)
  }
  const withUndo = (message: string, next: FrontMatter) => {
    const before = book.front_matter ?? {}
    write(next, true)
    onUndoable?.({
      message,
      run: () => {
        queryClient.setQueryData<Book>(['book', book.id], (b) => (b ? { ...b, front_matter: before } : b))
        mutate({ id: book.id, patch: { front_matter: before } })
      },
    })
  }

  const hasDedication = !!book.dedication?.trim()
  const base = baseSize(book, 'caption')
  const percent = dedicationPercent(book)
  const floor = Math.max(SIZE_RANGE.caption.min, hasDedication ? floorPercent(dedicationPx(book.dedication ?? ''), 'caption') : SIZE_RANGE.caption.min)
  const setPercent = (p: number) => write({ ...fm, size: ownSize(base, Math.max(floor, Math.min(SIZE_RANGE.caption.max, p))) })
  const saves = state?.saves ?? 0
  const savedNote = !hasDedication
    ? 'The book has no dedication. Add one above to put it on the title page.'
    : state?.combined
      ? `${savesLine(saves)}. The dedication prints under the title on page 1.`
      : state?.long
        ? 'The dedication prints on its own page until it fits under the title.'
        : saves > 0
          ? `Would save ${saves === 1 ? '1 page' : `${saves} pages`}: page 2 (blank) and the dedication's own page go.`
          : 'The title page and the dedication print on their own pages.'
  const status = update.isError ? `Could not save: ${(update.error as Error).message}. Run 061_book_front_matter.sql first.` : ''

  if (readOnly) {
    const s = shown?.state
    return (
      <Section title="Title and dedication" name="front-matter">
        <div data-front-matter data-front-readonly>
          <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>
            {fm.combine ? 'On: the title page and the dedication share one page.' : 'Off: the title page and the dedication print on their own pages.'} It is a
            book setting every version shares.
            {shown && (s ? (s.combined ? ` ${shown.name} prints its dedication under the title.` : '') : ` ${shown.name} has no dedication, so its title page prints alone.`)}
          </p>
          {onMaster && (
            <button onClick={onMaster} className="w-full rounded-lg text-sm font-medium cursor-pointer" style={{ minHeight: TAP, background: 'var(--accent)', color: '#fff' }} data-switch-master>
              Switch to Master to edit
            </button>
          )}
        </div>
      </Section>
    )
  }

  return (
    <Section title="Title and dedication" name="front-matter">
      <div className="space-y-3" data-front-matter>
        <button
          type="button"
          role="switch"
          aria-checked={fm.combine}
          disabled={!hasDedication}
          onClick={() => withUndo(fm.combine ? 'Title and dedication on their own pages again.' : 'Title and dedication on one page.', { ...fm, combine: !fm.combine })}
          className="w-full flex items-center gap-3 rounded-lg border px-3 text-left text-sm cursor-pointer disabled:opacity-40 disabled:cursor-default"
          style={{ minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)' }}
          data-front-combine
        >
          <span className="flex-1 min-w-0" style={{ color: 'var(--text-primary)' }}>
            Title and dedication on one page
          </span>
          <span aria-hidden="true" className="rounded-full relative flex-shrink-0" style={{ width: 38, height: 22, background: fm.combine ? 'var(--accent)' : 'var(--border-card)' }}>
            <span className="absolute rounded-full" style={{ top: 3, left: fm.combine ? 19 : 3, width: 16, height: 16, background: '#fff' }} />
          </span>
          <span className="text-xs w-6 text-right" style={{ color: 'var(--text-secondary)' }}>{fm.combine ? 'On' : 'Off'}</span>
        </button>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }} data-front-saves>
          {savedNote}
        </p>

        {state?.long && (
          <div className="rounded-lg px-3 py-2 text-xs" style={{ background: '#FFF4E5', border: '1px solid #E8B86A', color: '#5A3B00' }} data-front-long>
            <p className="font-semibold">Dedication is too long to share this page</p>
            <p className="mt-1">
              At {state.long.percent}% it does not fit under the title, so the title and the dedication print on their own pages, as before. The title is never
              made smaller for it.
            </p>
            <div className="flex flex-wrap gap-2 mt-2">
              {state.long.stepBack !== null && (
                <button onClick={() => setPercent(state.long!.stepBack!)} className="rounded-lg px-3 text-sm font-medium cursor-pointer" style={{ minHeight: TAP, background: 'var(--accent)', color: '#fff' }} data-front-step-back>
                  Step back to {state.long.stepBack}%
                </button>
              )}
              <button
                onClick={() => withUndo('Title and dedication on their own pages again.', { ...fm, combine: false })}
                className="rounded-lg px-3 text-sm font-medium cursor-pointer border"
                style={{ minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }}
                data-front-separate
              >
                Use separate pages
              </button>
            </div>
          </div>
        )}

        {fm.combine && hasDedication && (
          <>
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                Page color
              </p>
              <div className="grid grid-cols-2 gap-2">
                {PAGE_COLORS.map((c) => {
                  const on = (fm.color ?? 'white') === c.value
                  return (
                    <button
                      key={c.value}
                      onClick={() => !on && withUndo(`Title and dedication page: ${c.label}.`, { ...fm, color: c.value === 'white' ? null : c.value })}
                      aria-pressed={on}
                      className="flex items-center gap-2 rounded-lg border px-2 text-sm cursor-pointer"
                      style={{ minHeight: TAP, borderColor: on ? 'var(--accent)' : 'var(--border-card)', outline: on ? '2px solid var(--accent)' : undefined, background: 'var(--bg-page)' }}
                      data-front-color={c.value}
                    >
                      <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 6, background: SWATCH[c.value], border: '1px solid var(--border-card)', flexShrink: 0 }} />
                      <span className="truncate">{c.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                Dedication size (follows Captions, {base}% book-wide)
              </p>
              <div className="flex items-center gap-2">
                <button onClick={() => setPercent(percent - SIZE_STEP)} disabled={percent <= floor} className="rounded-lg border text-lg cursor-pointer disabled:opacity-40" style={{ minWidth: TAP, minHeight: TAP, borderColor: 'var(--border-card)' }} aria-label="Smaller" data-front-size-down>
                  -
                </button>
                <span className="text-sm tabular-nums w-14 text-center" data-front-size>
                  {percent}%
                </span>
                <button onClick={() => setPercent(percent + SIZE_STEP)} disabled={percent >= SIZE_RANGE.caption.max} className="rounded-lg border text-lg cursor-pointer disabled:opacity-40" style={{ minWidth: TAP, minHeight: TAP, borderColor: 'var(--border-card)' }} aria-label="Larger" data-front-size-up>
                  +
                </button>
                <button onClick={() => write({ ...fm, size: undefined })} disabled={fm.size === undefined} className="rounded-lg border px-3 text-sm cursor-pointer disabled:opacity-40" style={{ minHeight: TAP, borderColor: 'var(--border-card)' }} data-front-size-reset>
                  Reset
                </button>
              </div>
              {percent <= floor && floor > SIZE_RANGE.caption.min && <p className="text-[11px] mt-1" style={muted}>Never under 9 pt in print.</p>}
              <p className="text-[11px] mt-1" style={muted}>The title keeps its own size. Rotation does not apply to this page.</p>
            </div>
          </>
        )}
        {status && (
          <p className="text-[11px]" style={{ color: '#B23A35' }}>
            {status}
          </p>
        )}
      </div>
    </Section>
  )
}
