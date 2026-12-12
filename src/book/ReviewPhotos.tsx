import { useEffect, useRef, useState, type ReactNode } from 'react'
import { getStorageUrl, photoThumbUrl } from '../lib/helpers'
import { thumbTurnStyle } from './rotate'
import { CropControl } from './CropControl'
import { FlagChip } from './components'
import { ScaledPage } from './ScaledPage'
import { useElementWidth } from './useElementWidth'
import { cropOf, type CropValue } from './crop'
import { applyCrops, pageSlotInches, withCrop } from './editing'
import type { BookPhoto } from './model'
import type { BookPage, ItemFlag } from './paginate'
import type { CoverData } from './layouts'
import type { Book, BookPhotoSlot } from '../types'

/**
 * The review screen's photo strip: small thumbnails of the photos an item
 * has in the book (hero first), a quick sheet to remove one, make it the
 * hero or adjust its crop, and a tray to add the ones that are not in yet.
 * Every change goes through the same book_items update as the editor.
 */

/** Thumbnails shown before "+N". */
const STRIP_MAX = 4
/** Display size of a strip thumbnail, in CSS px; also its tap target. */
const THUMB = 48
const SAVE_DEBOUNCE_MS = 700

const sheetBorder = { borderColor: 'var(--border-card)' }
const smallButton = 'px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'

function hasHard(flags: ItemFlag[] | undefined) {
  return !!flags?.some((f) => f.severity === 'hard')
}

/** A small photo at a fixed size, loaded only when it scrolls near. */
function Thumb({ photo, size }: { photo: BookPhoto; size: number }) {
  // Turned in the book (rotate.ts): the same thumbnail turned inside a square that clips it.
  if (photo.turn) {
    return (
      <span className="block overflow-hidden rounded-md" style={{ width: size, height: size }}>
        <PlainThumb photo={photo} size={size} />
      </span>
    )
  }
  return <PlainThumb photo={photo} size={size} />
}

function PlainThumb({ photo, size }: { photo: BookPhoto; size: number }) {
  return (
    <img
      src={photoThumbUrl(photo)}
      alt=""
      loading="lazy"
      decoding="async"
      width={size}
      height={size}
      draggable={false}
      className="block object-cover rounded-md"
      style={{ width: size, height: size, backgroundColor: 'var(--border-card)', ...thumbTurnStyle(photo.turn) }}
    />
  )
}

function WarnIcon({ hard }: { hard: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
      <path d="M10 2 19 18H1Z" fill={hard ? '#E0504A' : '#E7A93B'} stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M10 8v4.5M10 14.6v.4" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function PhotoStrip({
  photos,
  flagsByPhoto,
  canAdd,
  onOpen,
  onAdd,
}: {
  photos: BookPhoto[]
  flagsByPhoto: Map<string, ItemFlag[]> | undefined
  canAdd: boolean
  onOpen: (photoId: string) => void
  onAdd: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [reason, setReason] = useState<string | null>(null)
  if (photos.length === 0 && !canAdd) return null
  const shown = expanded ? photos : photos.slice(0, STRIP_MAX)
  const more = photos.length - shown.length
  const reasonFlags = reason ? flagsByPhoto?.get(reason) ?? [] : []

  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-1.5">
        {shown.map((p, i) => {
          const flags = flagsByPhoto?.get(p.id)
          return (
            <div key={p.id} className="relative" style={{ width: THUMB, height: THUMB }}>
              <button
                onClick={() => onOpen(p.id)}
                className="block cursor-pointer rounded-md"
                style={{ outline: i === 0 ? '2px solid var(--accent)' : undefined, outlineOffset: 1 }}
                aria-label={i === 0 ? 'Hero photo, tap for options' : `Photo ${i + 1}, tap for options`}
              >
                <Thumb photo={p} size={THUMB} />
              </button>
              {flags && flags.length > 0 && (
                <button
                  onClick={() => setReason(reason === p.id ? null : p.id)}
                  className="absolute cursor-pointer flex items-center justify-center"
                  // A 28 px hit area around the 16 px icon, over the corner.
                  style={{ top: -8, right: -8, width: 28, height: 28 }}
                  aria-label={`Why: ${flags.map((f) => f.label).join(', ')}`}
                >
                  <WarnIcon hard={hasHard(flags)} />
                </button>
              )}
            </div>
          )
        })}
        {more > 0 && (
          <button
            onClick={() => setExpanded(true)}
            className="rounded-md border text-xs font-semibold cursor-pointer"
            style={{ width: THUMB, height: THUMB, ...sheetBorder, color: 'var(--text-secondary)' }}
            aria-label={`Show ${more} more photos`}
          >
            +{more}
          </button>
        )}
        {canAdd && (
          <button
            onClick={onAdd}
            className="rounded-md border border-dashed text-lg cursor-pointer"
            style={{ width: THUMB, height: THUMB, borderColor: 'var(--accent)', color: 'var(--accent)' }}
            aria-label="Add photos to the book"
          >
            +
          </button>
        )}
      </div>
      {reason && reasonFlags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 mt-1.5">
          {reasonFlags.map((f) => (
            <FlagChip key={f.kind} flag={f} />
          ))}
          <button onClick={() => setReason(null)} className="text-[11px] px-1 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
            Close
          </button>
        </div>
      )}
    </div>
  )
}

/** A bottom sheet on a phone, a centered card on a wide screen. Escape and the backdrop close it. */
function Sheet({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="w-full md:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-2xl md:rounded-2xl p-4"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 mb-3">
          <div className="flex-1 min-w-0 text-sm font-semibold truncate">{title}</div>
          <button onClick={onClose} className="px-3 py-2 rounded-lg text-xs font-medium text-white cursor-pointer" style={{ backgroundColor: 'var(--accent)' }}>
            Done
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

/**
 * One photo's quick actions. The crop is edited locally and saved 700 ms
 * after the last change, and when the sheet closes.
 */
export function PhotoSheet({
  book,
  title,
  photo,
  slots,
  flags,
  page,
  index,
  cover,
  onSetSlots,
  onRemove,
  onMakeFull,
  onClose,
}: {
  book: Book
  title: string
  photo: BookPhoto
  slots: BookPhotoSlot[]
  flags: ItemFlag[]
  /** The page the photo is placed on, and its slot there; null when it is not placed (item skipped). */
  page: BookPage | null
  index: number
  cover: CoverData
  onSetSlots: (next: BookPhotoSlot[]) => void
  onRemove: () => void
  /** Puts the photo on a page of its own just after its page (with Undo). */
  onMakeFull: () => void
  onClose: () => void
}) {
  const [cropping, setCropping] = useState(false)
  const at = slots.findIndex((s) => s.photo_id === photo.id)
  const [crop, setCropState] = useState<CropValue>(() => cropOf(slots[at]))
  const dirty = useRef(false)
  const latest = useRef({ crop, slots, onSetSlots })
  useEffect(() => {
    latest.current = { crop, slots, onSetSlots }
  })
  const [ref, width] = useElementWidth<HTMLDivElement>()

  const flush = () => {
    if (!dirty.current) return
    dirty.current = false
    const { crop: c, slots: s, onSetSlots: save } = latest.current
    save(s.map((slot) => (slot.photo_id === photo.id ? withCrop(slot, c) : slot)))
  }
  useEffect(() => {
    if (!dirty.current) return
    const t = setTimeout(flush, SAVE_DEBOUNCE_MS)
    return () => clearTimeout(t)
  })
  // Save a pending crop when the sheet closes.
  useEffect(() => () => flush(), []) // eslint-disable-line react-hooks/exhaustive-deps

  const setCrop = (c: CropValue) => {
    dirty.current = true
    setCropState(c)
  }
  const close = () => {
    flush()
    onClose()
  }

  // The hero is the first photo that prints (one kept off the page never is).
  const isHero = at >= 0 && slots.findIndex((s) => !s.off) === at
  // Already alone on a full page made for it.
  const alone = !!slots[at]?.full && (page?.photos.length ?? 0) === 1
  const slotIn = page ? pageSlotInches(book, page, index) : null
  const livePage = page ? applyCrops(page, new Map([[photo.id, crop]])) : null
  const size = Math.max(160, Math.min(300, width))

  return (
    <Sheet title={title} onClose={close}>
      {cropping && slotIn && livePage ? (
        <div className="md:grid md:grid-cols-2 md:gap-5">
          <div ref={ref} className="mb-4 md:mb-0 flex justify-center">
            {width > 0 && <ScaledPage page={livePage} cover={cover} size={size} />}
          </div>
          <div>
            <CropControl photo={photo} slotIn={slotIn} value={crop} onChange={setCrop} maxSize={280} />
            <button onClick={() => { flush(); setCropping(false) }} className={`${smallButton} mt-3`} style={sheetBorder}>
              Back
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex justify-center mb-3">
            <img
              src={getStorageUrl(photo.storage_path)}
              alt=""
              decoding="async"
              className="rounded-lg object-contain"
              style={{ maxWidth: '100%', maxHeight: '46vh', backgroundColor: 'var(--border-card)' }}
            />
          </div>
          {flags.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-3">
              {flags.map((f) => (
                <FlagChip key={f.kind} flag={f} />
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <button onClick={() => { onRemove(); onClose() }} className={smallButton} style={{ ...sheetBorder, color: '#E0504A', minHeight: 44 }}>
              Remove from book
            </button>
            <button
              onClick={() => at > 0 && onSetSlots([slots[at], ...slots.filter((_, i) => i !== at)])}
              disabled={isHero}
              className={smallButton}
              style={{ ...sheetBorder, minHeight: 44 }}
            >
              {isHero ? 'Hero photo' : 'Make hero'}
            </button>
            <button onClick={() => setCropping(true)} disabled={!slotIn} className={smallButton} style={{ ...sheetBorder, minHeight: 44 }}>
              Adjust crop
            </button>
            <button
              onClick={() => {
                flush()
                onMakeFull()
                onClose()
              }}
              disabled={!page || alone}
              className={smallButton}
              style={{ ...sheetBorder, minHeight: 44 }}
            >
              {alone ? 'On its own page' : 'Make full page'}
            </button>
          </div>
          {!slotIn && (
            <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
              This entry is not placed on a page yet (it is skipped), so there is no slot to crop to.
            </p>
          )}
          <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
            Removing only takes the photo out of this book. The journal keeps it.
          </p>
        </>
      )}
    </Sheet>
  )
}

/** Photos that could go in: tap one to add it at the end (it then leaves this list). */
export function AddPhotosSheet({
  title,
  photos,
  emptyText,
  onAdd,
  onClose,
}: {
  title: string
  photos: BookPhoto[]
  emptyText: string
  onAdd: (photo: BookPhoto) => void
  onClose: () => void
}) {
  return (
    <Sheet title={title} onClose={onClose}>
      {photos.length === 0 ? (
        <p className="text-sm py-6 text-center" style={{ color: 'var(--text-muted)' }}>{emptyText}</p>
      ) : (
        <>
          <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>Tap a photo to add it to the book.</p>
          <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))' }}>
            {photos.map((p) => (
              <button key={p.id} onClick={() => onAdd(p)} className="relative cursor-pointer rounded-md overflow-hidden" style={{ aspectRatio: '1' }} aria-label="Add this photo">
                <img
                  src={photoThumbUrl(p)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width={120}
                  height={120}
                  className="block w-full h-full object-cover"
                  style={{ backgroundColor: 'var(--border-card)' }}
                />
                <span className="absolute bottom-1 right-1 w-6 h-6 rounded-full text-white text-sm leading-6 text-center" style={{ backgroundColor: 'var(--accent)' }}>
                  +
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </Sheet>
  )
}
