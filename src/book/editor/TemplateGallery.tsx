import { useEffect, useMemo, useRef, useState } from 'react'
import type { Book, BookItem } from '../../types'
import { LAYOUTS, type LayoutId } from '../catalog'
import type { CoverData } from '../layouts'
import type { ItemView } from '../model'
import type { BookPage, Pagination } from '../paginate'
import { ScaledPage } from '../ScaledPage'
import type { useTextFitter } from '../fit'
import { FIT_TAG, groupLabel, slotBadge, templateNote, templateTiles, type PickFields, type PickTarget, type SlotFit } from '../layoutChoice'
import { PickPreview } from './LayoutChoice'
import { smallButton } from './parts'
import { usePickTiles } from './pickTiles'

const GAP = 12

const TAG_STYLE: Record<SlotFit | 'resize' | 'now' | 'here', { backgroundColor: string; color: string }> = {
  fits: { backgroundColor: 'rgba(47,125,91,0.15)', color: '#2F7D5B' },
  fewer: { backgroundColor: 'rgba(201,150,60,0.2)', color: '#8A6216' },
  more: { backgroundColor: 'rgba(59,92,158,0.15)', color: '#3B5C9E' },
  resize: { backgroundColor: 'var(--border-card)', color: 'var(--text-secondary)' },
  here: { backgroundColor: 'var(--border-card)', color: 'var(--text-secondary)' },
  now: { backgroundColor: 'var(--accent)', color: 'white' },
}

/** Scrolls the panel (the nearest scrolling ancestor, never the page behind it) so `el` is at its top or centre. */
function scrollPanel(el: Element | null | undefined, where: 'top' | 'center') {
  if (!el) return
  let box = el.parentElement
  while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement
  if (!box) return
  const r = el.getBoundingClientRect()
  const b = box.getBoundingClientRect()
  const top = box.scrollTop + r.top - b.top - (where === 'top' ? 8 : (b.height - r.height) / 2)
  box.scrollTo({ top: Math.max(0, top) })
}

function Tag({ kind, children }: { kind: keyof typeof TAG_STYLE; children: string }) {
  return (
    <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap" style={TAG_STYLE[kind]} data-tag={kind}>
      {children}
    </span>
  )
}

/**
 * All templates (the Layout section of the preview panel): every photo
 * layout as a large thumbnail of this page as it would print in it, with
 * this page's photos, crops, photo sizes and text and the default choice
 * (src/book/editor/pickTiles.ts), labelled with its slot count and a tag:
 * Fits, Fewer slots or More slots (templateTiles() in layoutChoice.ts),
 * Cannot be resized with the reason, and Now; a layout with fewer or more
 * slots than the page's photos also carries a badge on its thumbnail ("1
 * more slot"). Grouped by photo count under a heading, the page's own count
 * first. Layouts this page cannot use are dimmed at the end of their group
 * with the reason and cannot be tapped. Tapping one
 * opens the same preview as the Fewer and More rows (PickPreview) in place of
 * the gallery; Back returns to the thumbnail. Two columns in the docked
 * panel and on the phone, three when the panel is wide (expanded on a
 * desktop).
 */
export function TemplateGallery({
  itemId,
  view,
  book,
  fit,
  cover,
  target,
  pages,
  page,
  ids,
  fields,
  paginateWith,
  onApply,
}: {
  itemId: string
  view: ItemView
  book: Book
  fit: ReturnType<typeof useTextFitter>
  cover: CoverData
  target: PickTarget
  /** The item's pages now, in order. */
  pages: BookPage[]
  /** The target page as it prints now. */
  page: BookPage | undefined
  /** The photos meant for the target page (targetPhotos()). */
  ids: string[]
  fields: PickFields
  paginateWith: (item: BookItem) => Pagination | null
  /** Saves the pick (the panel's draft, Undo); the gallery closes after it. */
  onApply: (fields: PickFields, select: string | null, message: string) => void
}) {
  const n = ids.length
  const { seg, page: at } = target
  const tiles = useMemo(() => templateTiles(view, { seg, page: at }, page, n), [view, seg, at, page, n])
  const thumbs = usePickTiles({
    layouts: tiles.filter((t) => t.fit).map((t) => t.layout),
    force: tiles.filter((t) => !t.fit).map((t) => t.layout),
    fields,
    pages,
    page,
    target,
    ids,
    view,
    book,
    fit,
  })
  const [open, setOpen] = useState<LayoutId | null>(null)
  const [last, setLast] = useState<LayoutId | null>(null)
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const root = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  // The preview in view when it opens; the thumbnail it came from when it closes.
  useEffect(() => {
    if (open) scrollPanel(root.current, 'top')
    else if (last) scrollPanel(root.current?.querySelector(`[data-template="${last}"]`), 'center')
  }, [open, last])

  const cols = width >= 600 ? 3 : 2
  const size = Math.max(100, Math.floor((width - GAP * (cols - 1)) / cols))

  return (
    <div ref={root} className="mt-1" data-templates>
      {open ? (
        <>
          <button className={smallButton} style={{ borderColor: 'var(--border-card)', minHeight: 44 }} onClick={() => setOpen(null)} data-templates-back>
            Back to all templates
          </button>
          <PickPreview
            key={open}
            layout={open}
            itemId={itemId}
            view={view}
            book={book}
            cover={cover}
            target={target}
            pages={pages}
            ids={ids}
            fields={fields}
            paginateWith={paginateWith}
            onApply={onApply}
            onCancel={() => setOpen(null)}
          />
        </>
      ) : (
        <>
          <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
            Every layout with this page's {n} photo{n === 1 ? '' : 's'} and text. Tap one to see what happens to each photo before you apply it.
          </p>
          <div ref={setEl} className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: GAP }} data-template-grid={cols}>
            {width > 0 &&
              tiles.map((t, i) => {
                const p = thumbs.get(t.layout) ?? null
                const k = t.slots
                const note = templateNote(t.fit, k, n)
                const badge = slotBadge(k, n)
                const heading =
                  i === 0 || tiles[i - 1].slots !== k ? (
                    <h4
                      key={`g${k}`}
                      className="text-xs font-semibold mt-2"
                      style={{ gridColumn: '1 / -1', color: 'var(--text-secondary)' }}
                      data-template-group={k}
                    >
                      {groupLabel(k)}
                      {k === n ? ', like this page' : ''}
                    </h4>
                  ) : null
                return [
                  heading,
                  <button
                    key={t.layout}
                    type="button"
                    disabled={!t.fit}
                    onClick={() => {
                      if (!t.fit) return
                      setLast(t.layout)
                      setOpen(t.layout)
                    }}
                    className="flex flex-col items-start gap-1 text-left"
                    style={{ opacity: t.fit ? 1 : 0.45, cursor: t.fit ? 'pointer' : 'not-allowed' }}
                    data-template={t.layout}
                    data-fit={t.fit ?? 'unavailable'}
                    aria-label={`${LAYOUTS[t.layout].label}, ${k} slot${k === 1 ? '' : 's'}, ${t.fit ? FIT_TAG[t.fit] : t.unavailable}${t.notResizable ? ', cannot be resized' : ''}`}
                  >
                    <div className="rounded relative" style={{ outline: t.current ? '2px solid var(--accent)' : 'none', outlineOffset: 3 }}>
                      {p ? <ScaledPage page={p} cover={cover} size={size} /> : <div style={{ width: size, height: size }} />}
                      {badge && t.fit && (
                        <span
                          className="absolute text-[11px] font-semibold px-2 py-0.5 rounded-full"
                          style={{ top: 6, right: 6, backgroundColor: 'white', color: TAG_STYLE[t.fit].color, boxShadow: '0 1px 3px rgba(0,0,0,0.25)' }}
                          data-slot-badge={k > n ? 'more' : 'fewer'}
                        >
                          {badge}
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-medium leading-tight mt-1" style={{ color: 'var(--text-primary)' }}>
                      {LAYOUTS[t.layout].label}
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {k} slot{k === 1 ? '' : 's'}
                      </span>
                      {t.fit ? <Tag kind={t.fit}>{FIT_TAG[t.fit]}</Tag> : <Tag kind="here">Not for this page</Tag>}
                      {t.notResizable && <Tag kind="resize">Cannot be resized</Tag>}
                      {t.current && <Tag kind="now">Now</Tag>}
                    </span>
                    {note && (
                      <span className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                        {note}
                      </span>
                    )}
                    {t.notResizable && (
                      <span className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }} data-not-resizable>
                        {t.notResizable}
                      </span>
                    )}
                    {t.unavailable && (
                      <span className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }} data-unavailable>
                        {t.unavailable}
                      </span>
                    )}
                  </button>,
                ]
              })}
          </div>
        </>
      )}
    </div>
  )
}
