import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react'
import type { Book, BookPhotoSize } from '../../types'
import { pagePhotoPx } from '../edge'
import { dpiFlag, photoReadings, type BookPage } from '../paginate'
import { findSize, snapTo, type Divider } from '../sizes'
import { pageDividers, pageSnaps, resizable, valueText, withDivider } from '../sizeEdit'

/**
 * Photo sizes (049) on the page in the preview: a handle on every divider
 * between photos and one under the photo area (its height), dragged with
 * the mouse or a finger, snapping to the panel's points (as designed, even,
 * a photo uncropped, Fill the page); arrow keys nudge a focused handle.
 * Drawn over a 672 px page inside the preview's scaled page, like the safe
 * line, so it never prints. It changes the item's draft (photo_sizes), the
 * same as the panel's sliders.
 */
export function SizeHandles({
  book,
  page,
  room,
  list,
  scale,
  onChange,
}: {
  book: Book
  /** The page with the draft's sizes and crops. */
  page: BookPage
  /** The px the page's text leaves empty (fit.room()). */
  room: number
  list: BookPhotoSize[]
  /** The preview's scale (screen px per page px). */
  scale: number
  onChange: (next: BookPhotoSize[]) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: string; start: number; x: number; y: number; axis: 'x' | 'y'; span: number } | null>(null)
  const [active, setActive] = useState<{ id: string; label: string } | null>(null)
  const first = page.photoIds[0]

  // Flow layouts set their photos below the header, so the handles (drawn at the geometry) move with the
  // first photo to where it rendered. Written to the overlay's style: a layout measure, not React state.
  useLayoutEffect(() => {
    const box = ref.current
    const host = box?.parentElement
    const el = first && host ? host.querySelector(`[data-photo-id="${CSS.escape(first)}"]`) : null
    if (!box || !host || !el) return
    const h = host.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const s = h.width / 672 || 1
    const geo = pagePhotoPx(page, 0)
    box.style.transform = `translate(${(r.left - h.left) / s - geo.x}px, ${(r.top - h.top) / s - geo.y}px)`
  })

  if (!resizable(page).ok) return null
  const dividers = pageDividers(page, room).filter((d) => d.id !== 'grow' || d.max > 0)
  if (dividers.length === 0) return null
  const fill = !!findSize(list, page)?.fill
  const hit = Math.max(14, 28 / (scale || 1))
  const bar = Math.max(3, 3 / (scale || 1))

  const set = (d: Divider, value: number) => {
    const snaps = pageSnaps(page, room, d.id)
    const v = snapTo(value, snaps, d.span)
    onChange(withDivider(list, page, room, d.id, v))
    return snaps.find((p) => p.value === v)?.label ?? ''
  }
  const stop = (e: SyntheticEvent) => e.stopPropagation()
  const onDown = (e: ReactPointerEvent<HTMLDivElement>, d: Divider) => {
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus()
    drag.current = { id: d.id, start: d.value, x: e.clientX, y: e.clientY, axis: d.axis, span: d.span }
    setActive({ id: d.id, label: '' })
  }
  const onMove = (e: ReactPointerEvent<HTMLDivElement>, d: Divider) => {
    e.stopPropagation()
    const g = drag.current
    if (!g || g.id !== d.id) return
    const delta = (g.axis === 'y' ? e.clientY - g.y : e.clientX - g.x) / (scale || 1)
    setActive({ id: d.id, label: set(d, d.id === 'grow' ? g.start + delta : g.start + delta / g.span) })
  }
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    drag.current = null
    setActive(null)
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>, d: Divider) => {
    const dir = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key]
    if (!dir) return
    e.preventDefault()
    e.stopPropagation()
    const px = 4 * dir
    set(d, d.id === 'grow' ? d.value + px : d.value + px / d.span)
  }
  // The lowest DPI of the photos the divider moves, for the chip while dragging.
  const lowest = (d: Divider) => {
    const on = new Set([...d.before, ...d.after])
    const dpis = photoReadings(book, page).filter((r) => on.has(r.index) && r.dpi !== null).map((r) => r.dpi as number)
    return dpis.length ? Math.min(...dpis) : null
  }

  return (
    <div ref={ref} data-size-handles style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {dividers.map((d) => {
        const horizontal = d.axis === 'y'
        const x = d.line.x
        const y = d.line.y
        const on = active?.id === d.id
        const dpi = on ? lowest(d) : null
        const low = dpi !== null && !!dpiFlag(dpi)
        return (
          <div
            key={d.id}
            role="slider"
            tabIndex={0}
            aria-label={d.label}
            aria-valuemin={d.min}
            aria-valuemax={d.max}
            aria-valuenow={d.value}
            aria-valuetext={valueText(page, d, fill)}
            data-size-handle={d.id}
            onPointerDown={(e) => onDown(e, d)}
            onPointerMove={(e) => onMove(e, d)}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onClick={stop}
            onTouchStart={stop}
            onTouchEnd={stop}
            onKeyDown={(e) => onKey(e, d)}
            style={{
              position: 'absolute',
              pointerEvents: 'auto',
              touchAction: 'none',
              outline: 'none',
              cursor: horizontal ? 'row-resize' : 'col-resize',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              ...(horizontal
                ? { left: x, top: y - hit / 2, width: d.line.length, height: hit }
                : { left: x - hit / 2, top: y, width: hit, height: d.line.length }),
            }}
          >
            <div
              style={{
                position: 'absolute',
                background: on ? '#6B5CA5' : 'rgba(255,255,255,0.92)',
                boxShadow: '0 0 0 1px rgba(0,0,0,0.55)',
                borderRadius: bar,
                ...(d.id === 'grow' ? { opacity: on ? 1 : 0.8 } : null),
                ...(horizontal ? { left: 0, right: 0, height: bar } : { top: 0, bottom: 0, width: bar }),
              }}
            />
            <div
              style={{
                position: 'relative',
                background: on ? '#6B5CA5' : 'white',
                boxShadow: '0 0 0 1px rgba(0,0,0,0.55), 0 1px 4px rgba(0,0,0,0.35)',
                borderRadius: 999,
                ...(horizontal ? { width: 10 * bar, height: 3 * bar } : { width: 3 * bar, height: 10 * bar }),
              }}
            />
            {on && (
              <div
                data-size-chip
                style={{
                  position: 'absolute',
                  ...(horizontal ? { top: hit, left: '50%', transform: 'translateX(-50%)' } : { left: hit, top: '50%', transform: 'translateY(-50%)' }),
                  whiteSpace: 'nowrap',
                  padding: `${2 / (scale || 1)}px ${6 / (scale || 1)}px`,
                  borderRadius: 6 / (scale || 1),
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11 / (scale || 1),
                  background: 'rgba(20,24,34,0.88)',
                  color: low ? '#FFB4A8' : '#F2E8D5',
                }}
              >
                {[active?.label || valueText(page, d, fill), dpi !== null ? `${Math.round(dpi)} DPI` : null].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
