import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { BookCoverPlace, BookCoverPlaces, CoverPieceKey, CoverTextKey } from '../../types'
import type { CoverData } from '../layouts/cover'
import { BookCoverView } from '../layouts'
import { CoverMeasureContext, PhotoSourceContext } from '../layouts/measure'
import type { CoverStyle } from '../tokens'
import { splitWordmark } from '../layouts/style'
import {
  BIG_NUDGE,
  COVER_PX,
  NUDGE,
  PIECE_LABEL,
  SAFE_INSET,
  SCALE_MAX,
  SCALE_MIN,
  SCALE_STEP,
  cleanPlace,
  clampMove,
  fitInside,
  pieceGroups,
  placedCount,
  stepScale,
  unionRect,
  withPlace,
  type PieceGroup,
  type Rect,
} from '../coverPlace'
import { smallButton } from './parts'

const tap = { minHeight: 44, minWidth: 44 }
const PREVIEW_MAX = 420

/** The words a cover prints for a piece ('' prints nothing). */
function hasText(cover: CoverData, key: CoverTextKey): boolean {
  return !!(key === 'title' ? cover.title : key === 'subtitle' ? cover.subtitle : key === 'date' ? cover.dateLine : key === 'byline' ? cover.byline : cover.backQuote)
}

/**
 * Move and size the cover's text (2026-12-12, coverPlace.ts), in Cover
 * look: a preview of the cover (tap a word to pick it, then drag it; the
 * page scrolls everywhere else), the nudge pad (1 percent a tap, 5 with Big
 * step or Shift, held to repeat; arrow keys on the preview), the size (50
 * to 250 in steps of 5), Reset position, Reset size, Edit separately for a
 * word's linked pieces, and Reset all text with an Undo. While a piece moves
 * the preview shows the center lines, the 0.25 in safe line and the spine.
 * A piece never crosses the safe line (the trim on a photo-only cover with
 * Edge safety Off): a move is held at it, and a size it cannot take is
 * stepped back ("Too big for the cover"). The measured places go up to Cover
 * look for the contrast check.
 */
export default function CoverTextPlace({
  cover,
  style,
  which,
  place,
  shown,
  inset,
  onPlace,
  onRects,
}: {
  cover: CoverData
  style: CoverStyle
  which: 'front' | 'back'
  /** This style's map for this side. */
  place: BookCoverPlaces | undefined
  /** The words switched on. */
  shown: (k: CoverTextKey) => boolean
  /** How close to the trim words may print, px. */
  inset: number
  /** A change; with `undo` a message, the change offers an Undo. */
  onPlace: (next: BookCoverPlaces | undefined, undo?: string) => void
  onRects: (rects: Partial<Record<CoverTextKey, Rect>>) => void
}) {
  const groups = useMemo(
    () =>
      pieceGroups(style, which, { lead: !!splitWordmark(cover.title).lead, script: cover.titleFont === 'script' }).filter(
        (g) => hasText(cover, g.key) && shown(g.key),
      ),
    [style, which, cover, shown],
  )
  const [selected, setSelected] = useState<CoverPieceKey | null>(null)
  const [big, setBig] = useState(false)
  const [aids, setAids] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [rects, setRects] = useState<Partial<Record<CoverPieceKey, Rect>>>({})
  const rectsRef = useRef(rects)
  rectsRef.current = rects
  const placeRef = useRef(place)
  placeRef.current = place
  const wrap = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  // Starts small, so the preview never widens the panel before it is measured.
  const [width, setWidth] = useState(200)
  const k = width / COVER_PX
  const aidTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragging = useRef(false)

  // A piece no longer drawn (its word switched off, another side or style) is let go.
  const groupOf = useCallback((key: CoverPieceKey): PieceGroup | undefined => groups.find((g) => g.key === key || g.children.includes(key)), [groups])
  const sel = selected && groupOf(selected) ? selected : null

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(Math.min(PREVIEW_MAX, Math.floor(el.clientWidth))))
    ro.observe(el)
    setWidth(Math.min(PREVIEW_MAX, Math.floor(el.clientWidth)))
    return () => ro.disconnect()
  }, [])

  // Measure where each piece prints (cover px), after every render; set only when something moved.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const root = inner.current
    if (!root) return
    const base = root.getBoundingClientRect()
    const by = new Map<CoverPieceKey, Rect[]>()
    for (const el of root.querySelectorAll<HTMLElement | SVGElement>('[data-cover-piece]')) {
      if (getComputedStyle(el).visibility !== 'visible') continue
      const r = el.getBoundingClientRect()
      if (!r.width && !r.height) continue
      const key = el.getAttribute('data-cover-piece') as CoverPieceKey
      by.set(key, [...(by.get(key) ?? []), { x: (r.left - base.left) / k, y: (r.top - base.top) / k, w: r.width / k, h: r.height / k }])
    }
    const out: Partial<Record<CoverPieceKey, Rect>> = {}
    for (const g of groups) {
      // A word with its linked pieces is one box; a linked piece edited separately also has its own.
      const all = [g.key, ...g.children].flatMap((key) => by.get(key) ?? [])
      const u = unionRect(all)
      if (u) out[g.key] = u
      for (const c of g.children) {
        const cu = unionRect(by.get(c) ?? [])
        if (cu) out[c] = cu
      }
    }
    const round = (r: Rect) => ({ x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.w * 10) / 10, h: Math.round(r.h * 10) / 10 })
    for (const key of Object.keys(out) as CoverPieceKey[]) out[key] = round(out[key]!)
    if (JSON.stringify(out) !== JSON.stringify(rectsRef.current)) setRects(out)
  })

  // The contrast check reads each word where it prints now (the title with "The", the initial and the swash; the names without the dots).
  useEffect(() => {
    const words: Partial<Record<CoverTextKey, Rect>> = {}
    for (const g of groups) if (rects[g.key]) words[g.key] = rects[g.key]
    onRects(words)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(rects)])

  // After a size change, or new words: a moved piece that crosses the safe line is brought back inside it, and one
  // larger than the safe area is stepped back in size ("Too big for the cover").
  useEffect(() => {
    if (dragging.current) return
    let next = place
    let msg: string | null = null
    for (const g of groups)
      for (const key of [g.key, ...g.children]) {
        const own = cleanPlace(next?.[key])
        const r = rects[key]
        if (!own || !r) continue
        const fit = fitInside(r, inset)
        if (fit.tooBig && (own.s ?? 100) > SCALE_MIN) {
          next = withPlace(next, key, { s: stepScale(own.s ?? 100, -1) })
          msg = `Too big for the cover: ${PIECE_LABEL[key].toLowerCase()} held at ${stepScale(own.s ?? 100, -1)}%.`
        } else if (!fit.tooBig && (fit.dx || fit.dy)) {
          next = withPlace(next, key, { x: (own.x ?? 0) + fit.dx, y: (own.y ?? 0) + fit.dy })
          msg = msg ?? `Kept inside the ${inset ? 'safe line (0.25 in from the trim)' : 'trim'}.`
        }
      }
    if (next !== place && JSON.stringify(next) !== JSON.stringify(place)) {
      onPlace(next)
      if (msg) setNote(msg)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(rects), inset])

  const showAids = () => {
    setAids(true)
    if (aidTimer.current) clearTimeout(aidTimer.current)
    aidTimer.current = setTimeout(() => setAids(false), 1400)
  }
  useEffect(() => () => {
    if (aidTimer.current) clearTimeout(aidTimer.current)
  }, [])

  const ownOf = (key: CoverPieceKey): BookCoverPlace => cleanPlace(placeRef.current?.[key]) ?? {}

  /** Moves the selected piece by (dx, dy) percent, held at the safe line. */
  const nudge = useCallback(
    (key: CoverPieceKey, dx: number, dy: number) => {
      const r = rectsRef.current[key]
      const own = ownOf(key)
      const c = r ? clampMove(r, dx, dy, inset) : { dx, dy, held: false }
      setNote(c.held ? `Kept inside the ${inset ? 'safe line (0.25 in from the trim)' : 'trim'}.` : null)
      if (!c.dx && !c.dy) return
      const next = withPlace(placeRef.current, key, { x: (own.x ?? 0) + c.dx, y: (own.y ?? 0) + c.dy })
      placeRef.current = next
      // Until the next measure, the rect follows the move so a held key keeps clamping.
      if (r) rectsRef.current = { ...rectsRef.current, [key]: { ...r, x: r.x + (c.dx * COVER_PX) / 100, y: r.y + (c.dy * COVER_PX) / 100 } }
      onPlace(next)
      showAids()
    },
    [inset, onPlace],
  )

  const setScale = (key: CoverPieceKey, s: number) => {
    setNote(null)
    onPlace(withPlace(place, key, { s }))
    showAids()
  }

  // ── Picking and dragging on the preview ──
  const pickAt = (x: number, y: number): CoverPieceKey | null => {
    let best: { key: CoverPieceKey; area: number } | null = null
    for (const g of groups) {
      const sep = !!cleanPlace(place?.[g.key])?.sep
      for (const key of sep ? [...g.children, g.key] : [g.key]) {
        const r = rects[key]
        if (!r || x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) continue
        const area = r.w * r.h
        if (!best || area < best.area) best = { key, area }
      }
    }
    return best?.key ?? null
  }
  const toCover = (e: ReactPointerEvent) => {
    const b = inner.current!.getBoundingClientRect()
    return { x: (e.clientX - b.left) / k, y: (e.clientY - b.top) / k }
  }
  const drag = useRef<{ id: number; key: CoverPieceKey; x: number; y: number; start: BookCoverPlace; rect: Rect } | null>(null)
  const onHandleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!sel || !rects[sel]) return
    e.preventDefault()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // An unknown pointer (rare): the drag still follows while the pointer stays on the word.
    }
    const p = toCover(e)
    drag.current = { id: e.pointerId, key: sel, x: p.x, y: p.y, start: ownOf(sel), rect: rects[sel]! }
    dragging.current = true
    setAids(true)
  }
  const onHandleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const p = toCover(e)
    const c = clampMove(d.rect, ((p.x - d.x) * 100) / COVER_PX, ((p.y - d.y) * 100) / COVER_PX, inset)
    setNote(c.held ? `Kept inside the ${inset ? 'safe line (0.25 in from the trim)' : 'trim'}.` : null)
    onPlace(withPlace(placeRef.current, d.key, { x: (d.start.x ?? 0) + c.dx, y: (d.start.y ?? 0) + c.dy }))
  }
  const onHandleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    dragging.current = false
    showAids()
  }
  const onPreviewTap = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = toCover(e)
    setSelected(pickAt(p.x, p.y))
    setNote(null)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (!sel) return
    const step = e.shiftKey || big ? BIG_NUDGE : NUDGE
    const d = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : e.key === 'ArrowDown' ? [0, step] : null
    if (!d) return
    e.preventDefault()
    nudge(sel, d[0], d[1])
  }

  const selRect = sel ? rects[sel] : undefined
  const selOwn = sel ? ownOf(sel) : {}
  const selGroup = sel ? groupOf(sel) : undefined
  const isChild = !!(sel && selGroup && selGroup.key !== sel)
  const scale = selOwn.s ?? 100
  const moved = !!(selOwn.x || selOwn.y)
  const sepOn = !!(selGroup && cleanPlace(place?.[selGroup.key])?.sep)
  const count = placedCount(place)
  const spineX = which === 'front' ? 0 : COVER_PX

  return (
    <div className="grid gap-2 min-w-0" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-cover-text-place={which}>
      <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
        Move and size the words
      </div>
      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Tap a word on the cover to pick it, then drag it or use the arrows. The page scrolls as usual until a word is picked.
      </p>
      <div ref={wrap} style={{ width: '100%', minWidth: 0 }}>
        <div
          tabIndex={0}
          onKeyDown={onKey}
          onPointerUp={(e) => {
            if (!drag.current && e.target === e.currentTarget) onPreviewTap(e)
          }}
          className="relative rounded-md outline-none"
          style={{ width: width, height: width, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,.2)', cursor: 'pointer' }}
          aria-label="Cover preview: tap a word to pick it"
          data-cover-place-preview
        >
          <div ref={inner} style={{ width: COVER_PX, height: COVER_PX, transform: `scale(${k})`, transformOrigin: '0 0', pointerEvents: 'none' }}>
            <PhotoSourceContext.Provider value="screen">
              <CoverMeasureContext.Provider value={true}>
                <BookCoverView which={which} style={style} cover={cover} />
              </CoverMeasureContext.Provider>
            </PhotoSourceContext.Provider>
          </div>
          <svg aria-hidden="true" viewBox={`0 0 ${COVER_PX} ${COVER_PX}`} width={width} height={width} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }} data-cover-aids={aids ? 'on' : 'off'}>
            {aids && (
              <>
                <line x1={COVER_PX / 2} y1={0} x2={COVER_PX / 2} y2={COVER_PX} stroke="#ffffff" strokeOpacity={0.55} strokeWidth={1.5} strokeDasharray="6 6" />
                <line x1={0} y1={COVER_PX / 2} x2={COVER_PX} y2={COVER_PX / 2} stroke="#ffffff" strokeOpacity={0.55} strokeWidth={1.5} strokeDasharray="6 6" />
                <rect x={SAFE_INSET} y={SAFE_INSET} width={COVER_PX - 2 * SAFE_INSET} height={COVER_PX - 2 * SAFE_INSET} fill="none" stroke="#E0607E" strokeWidth={2} strokeDasharray="8 6" />
                <rect x={1} y={1} width={COVER_PX - 2} height={COVER_PX - 2} fill="none" stroke="#ffffff" strokeOpacity={0.8} strokeWidth={2} />
                <line x1={spineX} y1={0} x2={spineX} y2={COVER_PX} stroke="#4FA3E0" strokeWidth={8} />
                <text x={which === 'front' ? 10 : COVER_PX - 10} y={COVER_PX / 2 - 10} fill="#4FA3E0" fontSize={18} fontFamily="Inter, sans-serif" textAnchor={which === 'front' ? 'start' : 'end'}>
                  Spine
                </text>
              </>
            )}
            {selRect && <rect x={selRect.x - 3} y={selRect.y - 3} width={selRect.w + 6} height={selRect.h + 6} fill="none" stroke="#E5B547" strokeWidth={3} strokeDasharray="10 6" />}
          </svg>
          {sel && selRect && (
            // Only the picked word takes the drag (touch-action none on it alone), so the page still scrolls elsewhere.
            <div
              onPointerDown={onHandleDown}
              onPointerMove={onHandleMove}
              onPointerUp={onHandleUp}
              onPointerCancel={onHandleUp}
              style={{ position: 'absolute', left: selRect.x * k, top: selRect.y * k, width: selRect.w * k, height: selRect.h * k, touchAction: 'none', cursor: 'grab' }}
              aria-label={`Drag ${PIECE_LABEL[sel]}`}
              data-cover-drag-handle={sel}
            />
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="listbox" aria-label="Words">
        {groups.flatMap((g) => {
          const sep = !!cleanPlace(place?.[g.key])?.sep
          return [g.key, ...(sep ? g.children : [])].map((key) => {
            const own = cleanPlace(place?.[key])
            const on = sel === key
            return (
              <button
                key={key}
                role="option"
                aria-selected={on}
                onClick={() => {
                  setSelected(on ? null : key)
                  setNote(null)
                }}
                className="rounded-lg border px-3 text-sm cursor-pointer"
                style={{ ...tap, borderColor: on ? 'var(--accent)' : 'var(--border-card)', outline: on ? '2px solid var(--accent)' : undefined, background: 'var(--bg-page)', color: 'var(--text-primary)' }}
                data-cover-piece-chip={key}
              >
                {g.key !== key ? '· ' : ''}
                {PIECE_LABEL[key]}
                {own && (own.x || own.y || (own.s && own.s !== 100)) ? ` (${own.s && own.s !== 100 ? `${own.s}%` : 'moved'})` : ''}
              </button>
            )
          })
        })}
      </div>

      {sel && (
        <div className="grid gap-2 rounded-lg p-2" style={{ border: '1px solid var(--border-card)' }} data-cover-piece-controls={sel}>
          <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
            {PIECE_LABEL[sel]}
            {selGroup && selGroup.children.length > 0 && !isChild && !sepOn ? ` (with ${selGroup.children.map((c) => PIECE_LABEL[c].toLowerCase()).join(', ')})` : ''}
            {isChild ? ` (on its own, then with the ${PIECE_LABEL[selGroup!.key].toLowerCase()})` : ''}
          </div>
          <div>
            <div className="flex items-center justify-between text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>
              <span>Size</span>
              <span className="font-medium" style={{ color: 'var(--text-primary)' }} data-cover-piece-size>
                {scale}%{scale === 100 ? ' (as designed)' : ''}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} disabled={scale <= SCALE_MIN} onClick={() => setScale(sel, stepScale(scale, -1))} aria-label="Smaller" data-cover-size-down>
                -
              </button>
              <input
                type="range"
                min={SCALE_MIN}
                max={SCALE_MAX}
                step={SCALE_STEP}
                value={scale}
                onChange={(e) => setScale(sel, Number(e.target.value))}
                className="flex-1 cursor-pointer"
                style={{ accentColor: 'var(--accent)', minHeight: 44 }}
                aria-label={`${PIECE_LABEL[sel]} size`}
                data-cover-size-range
              />
              <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} disabled={scale >= SCALE_MAX} onClick={() => setScale(sel, stepScale(scale, 1))} aria-label="Larger" data-cover-size-up>
                +
              </button>
            </div>
          </div>
          <div className="flex items-start gap-3 flex-wrap">
            <NudgePad onNudge={(dx, dy, shift) => nudge(sel, dx * (shift || big ? BIG_NUDGE : NUDGE), dy * (shift || big ? BIG_NUDGE : NUDGE))} />
            <div className="grid gap-2 flex-1 min-w-[150px]">
              <button
                type="button"
                role="switch"
                aria-checked={big}
                onClick={() => setBig(!big)}
                className="rounded-lg border px-3 text-sm text-left cursor-pointer"
                style={{ ...tap, borderColor: big ? 'var(--accent)' : 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }}
                data-cover-big-step
              >
                Big step: {big ? '5% (on)' : '1% (off)'}
              </button>
              <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} disabled={!moved} onClick={() => onPlace(withPlace(place, sel, { x: 0, y: 0 }))} data-cover-reset-position>
                Reset position
              </button>
              <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} disabled={scale === 100} onClick={() => onPlace(withPlace(place, sel, { s: 100 }))} data-cover-reset-size>
                Reset size
              </button>
            </div>
          </div>
          {selGroup && selGroup.children.length > 0 && (
            <button
              type="button"
              role="switch"
              aria-checked={sepOn}
              onClick={() => {
                const g = selGroup
                if (sepOn) {
                  // Linked again: the linked pieces go back with their word, with an Undo.
                  let next = withPlace(place, g.key, { sep: undefined })
                  for (const c of g.children) next = withPlace(next, c, null)
                  setSelected(g.key)
                  onPlace(next, `${PIECE_LABEL[g.key]} and its linked pieces move together again.`)
                } else onPlace(withPlace(place, g.key, { sep: true }))
              }}
              className="rounded-lg border px-3 text-sm text-left cursor-pointer"
              style={{ ...tap, borderColor: sepOn ? 'var(--accent)' : 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }}
              data-cover-edit-separately={selGroup.key}
            >
              Edit separately: {sepOn ? `on (${selGroup.children.map((c) => PIECE_LABEL[c]).join(', ')} each have a chip)` : `off (${selGroup.children.map((c) => PIECE_LABEL[c].toLowerCase()).join(', ')} move with the ${PIECE_LABEL[selGroup.key].toLowerCase()})`}
            </button>
          )}
        </div>
      )}

      {note && (
        <p className="text-xs rounded-lg px-3 py-2" style={{ background: '#FBEFE3', border: '1px solid #E8C9A0', color: '#6B4A12' }} data-cover-place-note>
          {note}
        </p>
      )}

      <button
        className={smallButton}
        style={{ ...tap, borderColor: 'var(--border-card)' }}
        disabled={!place}
        onClick={() => {
          setSelected(null)
          setNote(null)
          onPlace(undefined, 'Every word back in its place.')
        }}
        data-cover-reset-all-text
      >
        Reset all text{count ? ` (${count} moved or sized)` : ''}
      </button>
    </div>
  )
}

/** Up, down, left and right, 44 px each; held, a button repeats; Shift takes the big step. */
function NudgePad({ onNudge }: { onNudge: (dx: number, dy: number, shift: boolean) => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => stop, [])
  const press = (dx: number, dy: number) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      const shift = e.shiftKey
      onNudge(dx, dy, shift)
      const repeat = (ms: number) => {
        timer.current = setTimeout(() => {
          onNudge(dx, dy, shift)
          repeat(70)
        }, ms)
      }
      repeat(420)
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // Keyboard users: Enter or Space nudges once.
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onNudge(dx, dy, e.shiftKey)
      }
    },
  })
  const cell = { width: 44, height: 44 }
  const btn = 'rounded-lg border text-lg cursor-pointer select-none'
  const st = { ...cell, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)', touchAction: 'none' as const }
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(3, 44px)' }} data-cover-nudge>
      <span />
      <button className={btn} style={st} aria-label="Move up" {...press(0, -1)} data-nudge="up">↑</button>
      <span />
      <button className={btn} style={st} aria-label="Move left" {...press(-1, 0)} data-nudge="left">←</button>
      <span />
      <button className={btn} style={st} aria-label="Move right" {...press(1, 0)} data-nudge="right">→</button>
      <span />
      <button className={btn} style={st} aria-label="Move down" {...press(0, 1)} data-nudge="down">↓</button>
      <span />
    </div>
  )
}
