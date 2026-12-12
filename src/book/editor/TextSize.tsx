import { useState } from 'react'
import type { Book, BookItem, BookPageSize } from '../../types'
import { useUpdateBook } from '../../hooks/useBooks'
import type { BookPage, Pagination } from '../paginate'
import type { ItemView } from '../model'
import { groupOf } from '../combine'
import {
  FLOOR_PX,
  SIZE_LABEL,
  SIZE_RANGE,
  SIZE_STEP,
  baseSize,
  countKind,
  floorPercent,
  pagePercent,
  recordAt,
  sizeLimitPages,
  sizeSpot,
  withContinue,
  withPageSize,
  withoutKind,
  type SizeKind,
} from '../textSize'
import { CAPTION_FONT_PX } from '../captions'
import { TYPE } from '../tokens'
import { Section } from './parts'
import type { ItemDraft } from './useItemDraft'
import type { PanelUndo } from './panelUndo'

const BTN = 'min-h-[44px] min-w-[44px] px-3 rounded-lg border text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
const border = { borderColor: 'var(--border-card)', color: 'var(--text-primary)' }
const KINDS: SizeKind[] = ['text', 'caption']

/** Whether a page has this kind of text: journal text, or a photo caption or page caption. */
function hasKind(page: BookPage, kind: SizeKind): boolean {
  if (kind === 'text') return page.blocks.length > 0 || !!page.quiet?.some((h) => h.blocks.length > 0)
  return page.photos.some((p) => !!p.caption) || (!!page.caption && (page.layout === 'full-bleed' || page.layout === 'navy-frame' || page.layout === 'mid-arch'))
}

/** The smallest designed px of this kind on the page, for the 9 pt floor. */
function designPx(page: BookPage, kind: SizeKind): number {
  if (kind === 'caption') {
    const photo = page.photos.some((p) => !!p.caption) ? CAPTION_FONT_PX : Infinity
    const own = page.caption ? (page.layout === 'mid-arch' ? 40 : 12) : Infinity
    return Math.min(photo, own)
  }
  const design = page.layout === 'combined-days' ? 13.5 : page.layout === 'white-mosaic' || page.layout === 'grid-day' ? 14 : TYPE.bodySize
  return design * (page.textScale ?? 1)
}

/** The range a page's size may take: the 9 pt floor, then the kind's range. */
function rangeOf(page: BookPage, kind: SizeKind): { min: number; max: number; floored: boolean } {
  const floor = floorPercent(designPx(page, kind), kind)
  return { min: Math.max(SIZE_RANGE[kind].min, floor), max: SIZE_RANGE[kind].max, floored: floor > SIZE_RANGE[kind].min }
}

function Stepper({
  label,
  value,
  min,
  max,
  onStep,
  onReset,
  resetOff,
  name,
}: {
  label: string
  value: number
  min: number
  max: number
  onStep: (pct: number) => void
  onReset: () => void
  resetOff: boolean
  name: string
}) {
  return (
    <div className="flex items-center gap-2" data-size-control={name}>
      <span className="text-sm flex-1" style={{ color: 'var(--text-primary)' }}>{label}</span>
      <button type="button" className={BTN} style={border} disabled={value <= min} onClick={() => onStep(Math.max(min, Math.ceil(value / SIZE_STEP) * SIZE_STEP - SIZE_STEP))} aria-label={`${label} smaller`} data-size-smaller>
        A-
      </button>
      <span className="text-sm tabular-nums w-14 text-center" style={{ color: 'var(--text-primary)' }} data-size-value>
        {value}%
      </span>
      <button type="button" className={BTN} style={border} disabled={value >= max} onClick={() => onStep(Math.min(max, Math.floor(value / SIZE_STEP) * SIZE_STEP + SIZE_STEP))} aria-label={`${label} larger`} data-size-larger>
        A+
      </button>
      <button type="button" className={BTN} style={border} disabled={resetOff} onClick={onReset} data-size-reset>
        Reset
      </button>
    </div>
  )
}

function limitNote(kind: SizeKind, value: number, r: { min: number; max: number; floored: boolean }): string | null {
  if (value >= r.max) return `${SIZE_LABEL[kind]} is at its largest (${r.max} percent).`
  if (value <= r.min)
    return r.floored
      ? kind === 'caption' && r.min >= 100
        ? 'Captions here already print under 9 pt, so they cannot get smaller.'
        : `${SIZE_LABEL[kind]} is at its smallest: under ${r.min} percent it would print under 9 pt (${FLOOR_PX} px).`
      : `${SIZE_LABEL[kind]} is at its smallest (${r.min} percent).`
  return null
}

/**
 * Text size (060, src/book/textSize.ts) in the preview panel: "Book text
 * size", the base for the whole book (book_books.text_size, caption_size),
 * with how many pages have their own size and Clear page overrides; then
 * the size of one page of this item (book_items.page_sizes, keyed as page
 * colors) for its journal text and captions, the too-long warning with
 * Continue on the next page or Step back, and Apply to all pages. Steps of 5
 * percent, never under 9 pt. Page changes are draft edits (Revert page edits
 * covers them) with an 8 second Undo; the book-wide actions ask first and
 * have an Undo too. Lazy (ItemEditorPanel).
 */
export function TextSizeSection({
  book,
  itemId,
  draft,
  pages,
  selPage,
  pagination,
  views,
  onShowPage,
  onUndoable,
}: {
  book: Book
  itemId: string
  draft: ItemDraft
  /** The item's pages in order, printed and left out. */
  pages: BookPage[]
  /** The page the panel is on (the selected photo's, else the first that prints). */
  selPage: BookPage | undefined
  pagination: Pagination | null
  views: ItemView[]
  onShowPage?: (pageNo: number) => void
  onUndoable: (undo: PanelUndo) => void
}) {
  const update = useUpdateBook()
  const [pageNo, setPageNo] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<null | { kind: 'all'; size: SizeKind } | { kind: 'clear' }>(null)
  const [error, setError] = useState<string | null>(null)
  const current = draft.current
  const printed = pages.filter((p) => !p.leftOut && (hasKind(p, 'text') || hasKind(p, 'caption')))
  if (!current) return null

  const all = new Map(pagination?.allByItem ?? [])
  all.set(itemId, pages)
  const leadOf = (id: string) => groupOf(pagination?.combined, id)?.lead ?? null
  const listOf = (id: string): BookPageSize[] => (id === itemId ? current.page_sizes ?? [] : views.find((v) => v.item.id === id)?.item.page_sizes ?? [])
  const page = printed.find((p) => p.number === pageNo) ?? (selPage && printed.includes(selPage) ? selPage : printed[0])

  const write = (lists: Map<string, BookPageSize[]>, message: string) => {
    const before = new Map([...lists.keys()].map((id) => [id, listOf(id)]))
    for (const [id, next] of lists) {
      if (id === itemId) draft.edit((f) => ({ ...f, page_sizes: next }))
      else void draft.writeOther([id], { page_sizes: next } as Partial<BookItem>)
    }
    onUndoable({
      message,
      run: ({ draft: d, editingId }) => {
        for (const [id, list] of before) {
          if (id === editingId && d.current) d.edit((f) => ({ ...f, page_sizes: list }))
          else d.updateItems.mutate({ ids: [id], patch: { page_sizes: list } as Partial<BookItem> })
        }
      },
    })
  }

  const setOn = (p: BookPage, kind: SizeKind, pct: number | null) => {
    const spot = sizeSpot(p, all, leadOf)
    if (!spot) return
    const next = withPageSize(listOf(spot.owner), p, spot, book, kind, pct)
    write(new Map([[spot.owner, next]]), `Page ${p.number}: ${SIZE_LABEL[kind].toLowerCase()} ${pct ?? baseSize(book, kind)} percent.`)
  }

  const applyAll = (kind: SizeKind, pct: number) => {
    const lists = new Map<string, BookPageSize[]>()
    let n = 0
    for (const p of pagination?.pages ?? []) {
      if (!hasKind(p, kind)) continue
      const spot = sizeSpot(p, all, leadOf)
      if (!spot) continue
      const r = rangeOf(p, kind)
      lists.set(spot.owner, withPageSize(lists.get(spot.owner) ?? listOf(spot.owner), p, spot, book, kind, Math.max(r.min, Math.min(r.max, pct))))
      n++
    }
    write(lists, `${SIZE_LABEL[kind]} at ${pct} percent on ${n} pages.`)
  }

  const overrides = views.reduce((n, v) => n + Math.max(countKind(listOf(v.item.id), 'text'), 0) + countKind(listOf(v.item.id), 'caption'), 0)
  const clearAll = () => {
    const lists = new Map<string, BookPageSize[]>()
    for (const v of views) {
      const list = listOf(v.item.id)
      if (!list.length) continue
      lists.set(v.item.id, withoutKind(withoutKind(list, 'text'), 'caption').filter((r) => !r.cont))
    }
    write(lists, `Page sizes cleared on ${lists.size} ${lists.size === 1 ? 'entry' : 'entries'}.`)
  }

  const setBase = (kind: SizeKind, pct: number) => {
    setError(null)
    update.mutate(
      { id: book.id, patch: kind === 'text' ? { text_size: pct } : { caption_size: pct } },
      { onError: (e) => setError(`Not saved: ${(e as { message?: string }).message ?? 'error'}. Book text size needs migration 060.`) },
    )
  }

  const bookPages = pagination?.pages ?? []
  const held = sizeLimitPages(book, views, bookPages)
  const attention = [...new Set([...bookPages.filter((p) => p.sizeLong).map((p) => p.number), ...held])].sort((a, b) => a - b)

  return (
    <Section title="Text size" name="text-size">
      <div className="rounded-lg border p-2 mb-3" style={{ borderColor: 'var(--border-divider)' }} data-book-text-size>
        <h3 className="text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>Book text size</h3>
        <div className="space-y-1">
          {KINDS.map((k) => {
            const v = baseSize(book, k)
            const r = { ...SIZE_RANGE[k], floored: false }
            return (
              <div key={k}>
                <Stepper label={SIZE_LABEL[k]} name={`book-${k}`} value={v} min={r.min} max={r.max} onStep={(pct) => setBase(k, pct)} onReset={() => setBase(k, 100)} resetOff={v === 100} />
                {limitNote(k, v, r) && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{limitNote(k, v, r)}</p>}
              </div>
            )
          })}
        </div>
        <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
          For the whole book. A page with its own size keeps it, over this base. Text never prints under 9 pt. Date headings, initials and page numbers do not change.
        </p>
        {error && <p className="text-xs mt-1" style={{ color: '#B3261E' }}>{error}</p>}
        {attention.length > 0 && (
          <div className="mt-2 text-xs" style={{ color: '#9A5B00' }} data-size-attention>
            {attention.length === 1 ? '1 page needs attention:' : `${attention.length} pages need attention:`}{' '}
            {attention.map((n) => (
              <button key={n} type="button" className="underline min-h-[44px] px-1 cursor-pointer" onClick={() => onShowPage?.(n)}>
                p. {n}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 mt-2 flex-wrap">
          <span className="text-xs flex-1" style={{ color: 'var(--text-secondary)' }} data-size-overrides>
            {overrides === 0 ? 'No page has its own size.' : overrides === 1 ? '1 page has its own size.' : `${overrides} pages have their own size.`}
          </span>
          <button type="button" className={BTN} style={border} disabled={overrides === 0} onClick={() => setConfirm({ kind: 'clear' })} data-size-clear>
            Clear page overrides
          </button>
        </div>
        {confirm?.kind === 'clear' && (
          <div className="mt-2 text-xs" data-size-confirm>
            <p style={{ color: 'var(--text-primary)' }}>Every page goes back to the book text size. The book base stays as it is.</p>
            <div className="flex gap-2 mt-1">
              <button type="button" className={BTN} style={border} onClick={() => { clearAll(); setConfirm(null) }}>Clear them</button>
              <button type="button" className={BTN} style={border} onClick={() => setConfirm(null)}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      {!page ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>This item has no journal text or captions on a page.</p>
      ) : (
        <>
          {printed.length > 1 && (
            <div className="flex gap-1 flex-wrap mb-2" role="radiogroup" aria-label="Page">
              {printed.map((p) => (
                <button key={p.number} type="button" role="radio" aria-checked={p === page} className={BTN} style={{ ...border, ...(p === page ? { borderColor: 'var(--accent)', outline: '2px solid var(--accent)' } : {}) }} onClick={() => { setPageNo(p.number); onShowPage?.(p.number) }}>
                  p. {p.number}
                </button>
              ))}
            </div>
          )}
          <h3 className="text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>This page (page {page.number})</h3>
          {page.layout === 'combined-days' && (
            <p className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>The size is for the whole combined page; each day's date heading stays as it is.</p>
          )}
          <div className="space-y-1">
            {KINDS.map((k) => {
              if (!hasKind(page, k)) return null
              const spot = sizeSpot(page, all, leadOf)
              const rec = spot ? recordAt(listOf(spot.owner), page, spot) : null
              const v = pagePercent(page, k)
              const r = rangeOf(page, k)
              const note = limitNote(k, v, r)
              return (
                <div key={k}>
                  <Stepper label={SIZE_LABEL[k]} name={`page-${k}`} value={v} min={r.min} max={r.max} onStep={(pct) => setOn(page, k, pct)} onReset={() => setOn(page, k, null)} resetOff={!rec?.[k]} />
                  {note && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }} data-size-limit>{note}</p>}
                  <button type="button" className={`${BTN} mt-1`} style={border} onClick={() => setConfirm({ kind: 'all', size: k })} data-size-apply-all={k}>
                    Apply to all pages
                  </button>
                  {confirm?.kind === 'all' && confirm.size === k && (
                    <div className="mt-1 text-xs" data-size-confirm>
                      <p style={{ color: 'var(--text-primary)' }}>
                        Set {SIZE_LABEL[k].toLowerCase()} to {v} percent on every page that has {k === 'text' ? 'journal text' : 'captions'}? Each page gets its own size; you can undo it.
                      </p>
                      <div className="flex gap-2 mt-1">
                        <button type="button" className={BTN} style={border} onClick={() => { applyAll(k, v); setConfirm(null) }}>Apply</button>
                        <button type="button" className={BTN} style={border} onClick={() => setConfirm(null)}>Cancel</button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {page.sizeLong && (
            <div className="mt-3 rounded-lg p-2 text-xs" style={{ background: 'rgba(179,38,30,0.08)', color: '#B3261E' }} data-size-long>
              <p className="font-semibold">Text is too long for this page at this size.</p>
              <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                At {page.sizeLong.at} percent the rest runs onto the next page (nothing is cut). It fits at {page.sizeLong.fitsAt} percent.
              </p>
              <div className="flex gap-2 mt-1 flex-wrap">
                <button
                  type="button"
                  className={BTN}
                  style={border}
                  onClick={() => {
                    const spot = sizeSpot(page, all, leadOf)
                    if (spot) write(new Map([[spot.owner, withContinue(listOf(spot.owner), page, spot, true)]]), `Page ${page.number}: the text continues on the next page.`)
                  }}
                  data-size-continue
                >
                  Continue on the next page
                </button>
                <button type="button" className={BTN} style={border} onClick={() => setOn(page, 'text', page.sizeLong!.fitsAt)} data-size-step-back>
                  Step back to {page.sizeLong.fitsAt}%
                </button>
              </div>
            </div>
          )}
          <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
            Only this page changes. Smaller text that now fits closes up the page after it on its own.
          </p>
        </>
      )}
    </Section>
  )
}
