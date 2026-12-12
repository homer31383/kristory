import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { lazyRetry } from '../../lib/lazyRetry'
import { cleanTextPlace, placeInset, placedCount, type Rect } from '../coverPlace'
import { useQueryClient } from '@tanstack/react-query'
import { useUpdateBook } from '../../hooks/useBooks'
import { photoThumbUrl } from '../../lib/helpers'
import { CropControl } from '../CropControl'
import { coverLook, storedLook, styleStrength, type CoverLook } from '../cover'
import {
  COVER_TEXTS,
  COVER_TEXT_LABEL,
  STRENGTH_DEFAULT,
  STRENGTH_FULL,
  STRENGTH_STEP,
  coverDpi,
  coverDraw,
  coverTextSpots,
  isStrong,
  spotContrast,
  type ContrastResult,
  type CoverSideKey,
} from '../coverLook'
import { loadSampleImage, sampleCoverPhoto } from '../coverSample'
import { DPI_HARD, DPI_SOFT } from '../catalog'
import { edgeSafety, photoRectPx } from '../edge'
import { useBookTheme, type CoverStyle } from '../tokens'
import type { CoverData } from '../layouts/cover'
import { COVER_STRENGTH_DEFAULT } from '../layouts/cover'
import type { PagePhoto } from '../paginate'
import type { Book, BookCoverChoice, BookCoverPlaces, CoverTextKey } from '../../types'
import { Section, smallButton } from './parts'
import type { PanelUndo } from './panelUndo'

// Move and size the words (2026-12-12): its own chunk, loaded with Cover look.
const CoverTextPlace = lazyRetry(() => import('./CoverTextPlace'))

const SIDE_LABEL: Record<CoverSideKey, string> = { front: 'Front cover', back: 'Back cover' }
const ID_KEY = { front: 'photo_id', back: 'back_photo_id' } as const
const SAVE_MS = 400
const tap = { minHeight: 44, minWidth: 44 }

/** What each style's decoration is called. */
const DECOR_LABEL: Record<CoverStyle, string> = { a: 'Frame and dots', b: 'Sprigs, leaves and dots' }

/** The words a cover has to print for each switch ('' prints nothing either way). */
function textOf(cover: CoverData, key: CoverTextKey): string {
  return key === 'title' ? cover.title : key === 'subtitle' ? cover.subtitle : key === 'date' ? cover.dateLine : key === 'byline' ? cover.byline : cover.backQuote
}

/** A switch row: 44 px, on and off said in words. */
function Toggle({ label, on, onChange, disabled, note, data }: { label: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean; note?: string; data?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="w-full flex items-center gap-3 rounded-lg border px-3 text-left text-sm cursor-pointer disabled:opacity-40 disabled:cursor-default"
      style={{ minHeight: 44, borderColor: 'var(--border-card)', background: 'var(--bg-page)' }}
      data-cover-toggle={data}
    >
      <span className="flex-1 min-w-0">
        <span style={{ color: 'var(--text-primary)' }}>{label}</span>
        {note && <span className="block text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{note}</span>}
      </span>
      <span
        aria-hidden="true"
        className="rounded-full relative flex-shrink-0"
        style={{ width: 38, height: 22, background: on ? 'var(--accent)' : 'var(--border-card)', transition: 'background 0.15s' }}
      >
        <span className="absolute rounded-full" style={{ top: 3, left: on ? 19 : 3, width: 16, height: 16, background: '#fff', transition: 'left 0.15s' }} />
      </span>
      <span className="text-xs w-6 text-right" style={{ color: 'var(--text-secondary)' }}>{on ? 'On' : 'Off'}</span>
    </button>
  )
}

/**
 * The contrast of each word over the photo as it prints (coverLook.ts
 * spotContrast()), read from the photo drawn on a small canvas. Empty while
 * it loads or when the photo cannot be read; `unreadable` says so.
 */
function useContrast(
  photo: PagePhoto | undefined,
  style: CoverStyle,
  which: CoverSideKey,
  draw: ReturnType<typeof coverDraw>,
  /** Where each word prints now (measured in Move and size the words); missing: where the design puts it. */
  at: Partial<Record<CoverTextKey, Rect>> = {},
): { rows: ContrastResult[]; unreadable: boolean } {
  const { color: P } = useBookTheme()
  const [state, setState] = useState<{ key: string; rows: ContrastResult[]; unreadable: boolean }>({ key: '', rows: [], unreadable: false })
  const src = photo ? photoThumbUrl(photo.photo) : ''
  const shown = COVER_TEXTS[which].filter(draw.show)
  const key = photo ? `${src}|${photo.focalX}|${photo.focalY}|${JSON.stringify(photo.photo.turn ?? null)}|${style}|${which}|${draw.faint}|${draw.color}|${draw.scrim}|${shown.join(',')}|${JSON.stringify(at)}` : ''
  useEffect(() => {
    if (!photo || !shown.length || (draw.faint === 0 && draw.color === 0)) return
    let stop = false
    loadSampleImage(src)
      .then((img) => {
        if (stop) return
        const read = sampleCoverPhoto(img, photo)
        if (!read) return setState({ key, rows: [], unreadable: true })
        const base = style === 'a' ? P.plum : P.navy2
        const rows = coverTextSpots(style, which, P)
          .filter((s) => draw.show(s.key))
          .map((s) => (at[s.key] ? { ...s, rect: at[s.key]! } : s))
          .map((s) => spotContrast(s, read(s), { style, base, faint: draw.faint, color: draw.color, glowOn: draw.anyText, glowColor: P.navyDeep, scrim: draw.scrim }))
        setState({ key, rows, unreadable: false })
      })
      .catch(() => !stop && setState({ key, rows: [], unreadable: true }))
    return () => {
      stop = true
    }
    // The key stands for every input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state.key === key ? state : { rows: [], unreadable: false }
}

/**
 * Cover look (photo-only covers, 2026-12-12): in Book wording, for the
 * cover style the book prints. Per cover: the photo's strength (5 percent
 * steps to 100, Full photo, Reset to the style's own default), its focal
 * point against a cover-shaped crop, a switch for each word the cover
 * draws, its decoration, the scrim behind the words over a strong photo,
 * and a note where a word is hard to read over the photo. Photo only turns
 * every word and the decoration off and the photo to 100 at once, with an
 * Undo. Saved to book_books.cover_choice (front, back) a moment after the
 * last change; like the rest of Book wording it belongs to the whole book,
 * so Revert page edits does not cover it. `readOnly` (a version): what the
 * master does, with Switch to Master.
 */
export default function CoverLookSection({
  book,
  cover,
  style,
  readOnly = false,
  onMaster,
  onUndoable,
}: {
  book: Book
  cover: CoverData
  style: CoverStyle
  readOnly?: boolean
  onMaster?: () => void
  onUndoable?: (undo: PanelUndo) => void
}) {
  const update = useUpdateBook()
  const queryClient = useQueryClient()
  const [which, setWhich] = useState<CoverSideKey>('front')
  const value: BookCoverChoice = useMemo(() => book.cover_choice ?? {}, [book.cover_choice])
  const look = coverLook(value[which])
  const photo = which === 'front' ? cover.frontPhoto : cover.backPhoto
  const side = which === 'front' ? cover.frontSide : cover.backSide
  const draw = coverDraw(style, which, (which === 'front' ? cover.frontStrength : cover.backStrength) ?? COVER_STRENGTH_DEFAULT, side, !!photo)
  const strength = styleStrength(look, style)
  // Moved and sized words (coverPlace.ts): their measured places feed the contrast check, per side.
  const [placed, setPlaced] = useState<{ which: CoverSideKey; style: CoverStyle; rects: Partial<Record<CoverTextKey, Rect>> } | null>(null)
  const contrast = useContrast(photo, style, which, draw, placed && placed.which === which && placed.style === style ? placed.rects : undefined)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<BookCoverChoice | null>(null)
  const { mutate } = update

  const flush = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = pending.current
    pending.current = null
    if (next) mutate({ id: book.id, patch: { cover_choice: next } })
  }
  // Closing the panel saves what is pending.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => flush(), [])

  /** Shows the change at once (the Preview reads the book from the cache) and saves it a moment after the last one. */
  const write = (next: BookCoverChoice, now = false) => {
    queryClient.setQueryData<Book>(['book', book.id], (b) => (b ? { ...b, cover_choice: next } : b))
    pending.current = next
    if (timer.current) clearTimeout(timer.current)
    if (now) flush()
    else timer.current = setTimeout(flush, SAVE_MS)
  }
  const setLook = (patch: Partial<CoverLook>, extra: Partial<BookCoverChoice> = {}) => {
    const next: BookCoverChoice = { ...value, ...extra, [which]: storedLook({ ...look, ...patch }) }
    if (!next[which]) delete next[which]
    write(next)
  }
  const setStrength = (v: number) => {
    const s = Math.min(STRENGTH_FULL, Math.max(0, Math.round(v)))
    setLook(style === 'a' ? { aStrength: s, none: false } : { strength: s, none: false })
  }
  const setText = (k: CoverTextKey, on: boolean) => setLook({ textOff: on ? look.textOff.filter((x) => x !== k) : [...look.textOff, k] })
  const withUndo = (message: string, next: BookCoverChoice) => {
    const before = book.cover_choice ?? null
    write(next, true)
    onUndoable?.({
      message,
      run: () => {
        queryClient.setQueryData<Book>(['book', book.id], (b) => (b ? { ...b, cover_choice: before } : b))
        mutate({ id: book.id, patch: { cover_choice: before } })
      },
    })
  }
  const photoOnly = () => {
    const off = [...new Set([...look.textOff, ...COVER_TEXTS[which]])]
    const l = { ...look, textOff: off, decor: false, none: false, ...(style === 'a' ? { aStrength: STRENGTH_FULL } : { strength: STRENGTH_FULL }) }
    withUndo(`${SIDE_LABEL[which]}: photo only.`, { ...value, [which]: storedLook(l) })
  }
  const resetLook = () => {
    const l = { ...look, textOff: [], decor: true, scrim: true, place: cleanTextPlace({ ...look.place, [style]: undefined }), ...(style === 'a' ? { aStrength: STRENGTH_DEFAULT.a } : { strength: STRENGTH_DEFAULT.b }) }
    const next: BookCoverChoice = { ...value, [which]: storedLook(l) }
    if (!next[which]) delete next[which]
    withUndo(`${SIDE_LABEL[which]} back as designed.`, next)
  }

  /** Moved and sized words for this style on this side; with a message, an Undo. */
  const setPlace = useCallback(
    (map: BookCoverPlaces | undefined, undo?: string) => {
      const cur = coverLook((queryClient.getQueryData<Book>(['book', book.id])?.cover_choice ?? {})[which])
      const placeNext = cleanTextPlace({ ...cur.place, [style]: map })
      const fresh = queryClient.getQueryData<Book>(['book', book.id])?.cover_choice ?? {}
      const next: BookCoverChoice = { ...fresh, [which]: storedLook({ ...cur, place: placeNext }) }
      if (!next[which]) delete next[which]
      if (undo) withUndo(undo, next)
      else write(next)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book.id, which, style],
  )
  const onRects = useCallback((rects: Partial<Record<CoverTextKey, Rect>>) => setPlaced({ which, style, rects }), [which, style])

  const strong = isStrong(strength)
  const box = photoRectPx(which === 'front' ? 'cover-b' : 'back-b', 0, 'right', edgeSafety(cover.edge))!
  const dpi = photo && strong ? coverDpi(photo.photo, box, photo.focalX, photo.focalY) : null
  const poor = contrast.rows.filter((r) => !r.ok)
  const allOff = COVER_TEXTS[which].every((k) => !draw.show(k))
  const photoOnlyNow = allOff && !draw.decor && strength === STRENGTH_FULL

  if (readOnly) {
    const offList = COVER_TEXTS[which].filter((k) => !draw.show(k)).map((k) => COVER_TEXT_LABEL[k].toLowerCase())
    return (
      <Section title="Cover look" name="cover-look">
        <SideTabs which={which} onPick={setWhich} />
        <p className="text-xs mt-2 mb-2" style={{ color: 'var(--text-secondary)' }} data-cover-look-readonly>
          The cover look is the master's: photo at {strength}%{offList.length ? `, ${offList.join(', ')} off` : ', every word on'}
          {draw.decor ? '' : ', decoration off'}
          {placedCount(look.place?.[style]) ? `, ${placedCount(look.place?.[style])} words moved or sized (the master's positions)` : ''}. It is blocked while you preview a version, so a change never reaches every version by mistake.
        </p>
        {onMaster && (
          <button onClick={onMaster} className="w-full rounded-lg text-sm font-medium cursor-pointer" style={{ minHeight: 44, background: 'var(--accent)', color: '#fff' }} data-switch-master>
            Switch to Master to edit
          </button>
        )}
      </Section>
    )
  }

  return (
    <Section title="Cover look" name="cover-look">
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
        Cover style {style.toUpperCase()}. A photo-only cover is just the photo: turn the words off, or tap Photo only. Saved for the whole book,
        on screen, in print and in the PDF.
      </p>
      <SideTabs which={which} onPick={setWhich} />

      <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-cover-look={which}>
        <button
          className="w-full rounded-lg text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default"
          style={{ minHeight: 44, background: photoOnlyNow ? 'var(--bg-page)' : 'var(--accent)', color: photoOnlyNow ? 'var(--text-secondary)' : '#fff', border: '1px solid var(--border-card)' }}
          onClick={photoOnly}
          disabled={!photo || photoOnlyNow}
          data-cover-photo-only
        >
          {photoOnlyNow ? 'Photo only (this cover is)' : 'Photo only'}
        </button>
        {!photo && (
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }} data-cover-no-photo>
            This cover has no photo ({look.none ? 'No photo is chosen in Book settings' : 'the book has no photo to use yet'}). Choose one in Cover photos.
          </p>
        )}

        <div data-cover-strength-control>
          <div className="flex items-center justify-between text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>
            <span>Photo strength</span>
            <span className="font-medium" style={{ color: 'var(--text-primary)' }} data-cover-strength-value>
              {strength}%{strength === STRENGTH_DEFAULT[style] ? ' (as designed)' : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} disabled={!photo || strength <= 0} onClick={() => setStrength(Math.ceil(strength / STRENGTH_STEP) * STRENGTH_STEP - STRENGTH_STEP)} aria-label="Fainter" data-cover-strength-down>
              -
            </button>
            <input
              type="range"
              min={0}
              max={STRENGTH_FULL}
              step={STRENGTH_STEP}
              value={strength}
              disabled={!photo}
              onChange={(e) => setStrength(Number(e.target.value))}
              className="flex-1 cursor-pointer"
              style={{ accentColor: 'var(--accent)', minHeight: 44 }}
              aria-label="Photo strength"
              data-cover-strength-range
            />
            <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} disabled={!photo || strength >= STRENGTH_FULL} onClick={() => setStrength(Math.floor(strength / STRENGTH_STEP) * STRENGTH_STEP + STRENGTH_STEP)} aria-label="Stronger" data-cover-strength-up>
              +
            </button>
          </div>
          <div className="flex flex-wrap gap-2 mt-2">
            <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} disabled={!photo || strength === STRENGTH_FULL} onClick={() => setStrength(STRENGTH_FULL)} data-cover-full>
              Full photo
            </button>
            <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} disabled={strength === STRENGTH_DEFAULT[style]} onClick={() => setStrength(STRENGTH_DEFAULT[style])} data-cover-strength-reset>
              Reset ({STRENGTH_DEFAULT[style]}%)
            </button>
          </div>
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
            {style === 'b'
              ? 'Up to 60% the photo is the faint grey look as designed; above it the photo comes in, in color, and at 100% it fills the cover to the edge.'
              : 'Cover style A is designed with no photo (0%). Raised, the photo shows over the plum, and at 100% it fills the cover to the edge.'}
          </p>
          {dpi !== null && dpi < DPI_SOFT && (
            <p className="text-[11px] mt-1" style={{ color: dpi < DPI_HARD ? '#B23A35' : '#9A6B12' }} data-cover-dpi>
              {Math.round(dpi)} DPI at the cover size: the photo may print soft. {DPI_SOFT} DPI or more is best for a photo this large.
            </p>
          )}
        </div>

        {photo && (
          <div data-cover-focal>
            <div className="text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              Focus point: drag on the photo. The outline is what the square cover shows.
            </div>
            <CropControl
              key={`${which}:${photo.photo.id}`}
              photo={photo.photo}
              slotIn={{ w: box.w / 96, h: box.h / 96 }}
              value={{ focalX: photo.focalX, focalY: photo.focalY, zoom: 1 }}
              // A point chosen here is stored, and pins an automatic photo so the point stays with it.
              onChange={(v) => setLook({ focalX: v.focalX, focalY: v.focalY }, value[ID_KEY[which]] ? {} : { [ID_KEY[which]]: photo.photo.id })}
              maxSize={240}
              focalOnly
            />
            {strong && !look.focalSet && photo.face && (
              <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>Centered on the faces. Drag to choose another point.</p>
            )}
            {look.focalSet && (
              <button className={`${smallButton} mt-2`} style={{ ...tap, borderColor: 'var(--border-card)' }} onClick={() => setLook({ focalX: 0.5, focalY: 0.5, focalSet: false })} data-cover-focal-reset>
                Recenter
              </button>
            )}
          </div>
        )}

        <div className="grid gap-2" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-cover-texts>
          <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Words on the cover</div>
          {COVER_TEXTS[which].map((k) => (
            <Toggle
              key={k}
              label={COVER_TEXT_LABEL[k]}
              on={draw.show(k)}
              onChange={(on) => setText(k, on)}
              note={textOf(cover, k) ? `"${textOf(cover, k)}"` : 'Nothing to print (empty in Book wording)'}
              data={k}
            />
          ))}
          <Toggle label={DECOR_LABEL[style]} on={draw.decor} onChange={(on) => setLook({ decor: on })} note="Decoration, not words" data="decor" />
          <Toggle
            label="Scrim behind the words"
            on={look.scrim}
            onChange={(on) => setLook({ scrim: on })}
            disabled={!photo || !strong || allOff}
            note={strong && !allOff ? 'A soft wash so the words read over a strong photo' : 'Comes on by itself over a photo above 60%'}
            data="scrim"
          />
        </div>

        {draw.anyText && (
          <Suspense fallback={<p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Loading...</p>}>
            <CoverTextPlace
              key={`${which}:${style}`}
              cover={cover}
              style={style}
              which={which}
              place={look.place?.[style]}
              shown={draw.show}
              inset={placeInset(edgeSafety(cover.edge), strong && !!photo)}
              onPlace={setPlace}
              onRects={onRects}
            />
          </Suspense>
        )}

        {poor.length > 0 && (
          <div className="rounded-lg px-3 py-2 text-xs" style={{ background: '#FBEFE3', border: '1px solid #E8C9A0', color: '#6B4A12' }} data-cover-contrast>
            <div className="font-medium mb-1">Hard to read over this photo</div>
            {poor.map((r) => (
              <div key={r.key}>
                {COVER_TEXT_LABEL[r.key]}: {r.ratio} to 1 (needs {r.needs} to 1).
              </div>
            ))}
            <div className="mt-1">{look.scrim && strong ? 'Move the focus point, lower the strength, or turn those words off.' : strong ? 'Turn the scrim on, move the focus point, or turn those words off.' : 'Move the focus point or lower the strength.'}</div>
          </div>
        )}
        {contrast.unreadable && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>The contrast could not be checked: the photo could not be read here.</p>}

        <button className={smallButton} style={{ ...tap, borderColor: 'var(--border-card)' }} onClick={resetLook} data-cover-look-reset>
          Reset this cover to its design
        </button>
      </div>
    </Section>
  )
}

function SideTabs({ which, onPick }: { which: CoverSideKey; onPick: (w: CoverSideKey) => void }) {
  return (
    <div className="flex gap-2" role="tablist">
      {(['front', 'back'] as const).map((w) => (
        <button
          key={w}
          role="tab"
          aria-selected={which === w}
          onClick={() => onPick(w)}
          className="flex-1 rounded-lg border text-sm cursor-pointer"
          style={{ minHeight: 44, borderColor: which === w ? 'var(--accent)' : 'var(--border-card)', color: which === w ? 'var(--accent)' : 'var(--text-primary)', fontWeight: which === w ? 600 : 400 }}
          data-cover-look-side={w}
        >
          {SIDE_LABEL[w]}
        </button>
      ))}
    </div>
  )
}
