import type { Book, BookPhotoSize } from '../../types'
import { FlagChip } from '../components'
import { cropFlag, cropLimit, dpiFlag, photoReadings, SIZES_UNUSED_FLAG, type BookPage } from '../paginate'
import { findSize, snapTo, unusedSizes, type Divider } from '../sizes'
import { hasPageSize, inches, pageCanGrow, pageDividers, pageSnaps, resizable, valueText, withDivider, withFill, withoutPageSize } from '../sizeEdit'
import { Section, smallButton } from './parts'

/**
 * "Photo sizes" (049) in the preview panel, for the page of the selected
 * photo: Fill the page (the photo area takes the room the text leaves), the
 * photo area's height, and a slider for every divider between photos, each
 * with snap points (as designed, even, a photo uncropped) and nudge buttons
 * for phones. The preview's handles change the same sizes. Every change is
 * a draft edit of book_items.photo_sizes (autosaved, last save wins); the
 * words on the page never move.
 */
export function PhotoSizes({
  book,
  page,
  title,
  pages,
  list,
  room,
  onChange,
  handles,
  onHandles,
}: {
  book: Book
  /** The selected photo's page, with the draft's sizes and crops. */
  page: BookPage | undefined
  title: string
  /** Every page of the item (for sizes no page uses). */
  pages: BookPage[]
  list: BookPhotoSize[]
  /** The px the page's text leaves empty (fit.room()); null until the book fonts load. */
  room: number | null
  onChange: (next: BookPhotoSize[]) => void
  /** Handles on the page in the preview. */
  handles: boolean
  onHandles: (on: boolean) => void
}) {
  if (!page || page.photos.length === 0) return null
  const unused = unusedSizes(list, pages)
  const can = resizable(page)
  const stored = hasPageSize(list, page)
  const free = room ?? 0
  const dividers = can.ok ? pageDividers(page, free) : []
  const grow = dividers.find((d) => d.id === 'grow')
  const fill = !!findSize(list, page)?.fill
  const set = (id: string, value: number) => onChange(withDivider(list, page, free, id, value))

  return (
    <Section
      title={title}
      name="sizes"
      right={
        stored ? (
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => onChange(withoutPageSize(list, page))} data-sizes-reset>
            Reset to design
          </button>
        ) : undefined
      }
    >
      {unused.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-2" data-sizes-unused>
          <FlagChip flag={SIZES_UNUSED_FLAG} />
          <span className="text-[11px] flex-1 min-w-0" style={{ color: 'var(--text-secondary)' }}>
            {unused.length === 1 ? 'Sizes made for a page' : `${unused.length} sizes made for pages`} of this entry that now {unused.length === 1 ? 'has' : 'have'} other photos or another layout. They work again if the page gets them back.
          </span>
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => onChange(list.filter((r) => !unused.includes(r)))}>
            Clear
          </button>
        </div>
      )}

      {!can.ok ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }} data-sizes-note>
          {can.reason}
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Sizes never change which words print on this page.
          </p>

          {pageCanGrow(page) && (
            <div>
              <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={fill && free > 0}
                  disabled={!free}
                  onChange={(e) => onChange(withFill(list, page, e.target.checked))}
                  style={{ accentColor: 'var(--accent)' }}
                  data-sizes-fill
                />
                Fill the page
              </label>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }} data-sizes-room>
                {room === null
                  ? 'Measuring the page...'
                  : free === 0
                    ? 'The text fills this page, so the photos have no room to grow.'
                    : `${inches(free)} free on this page. The photos grow into it; the text and the page number stay where they are.`}
              </p>
              {grow && free > 0 && <DividerSlider page={page} divider={grow} room={free} onSet={set} fill={fill} />}
            </div>
          )}

          {dividers
            .filter((d) => d.id !== 'grow')
            .map((d) => (
              <DividerSlider key={d.id} page={page} divider={d} room={free} onSet={set} />
            ))}

          <Readings book={book} page={page} />

          <label className="flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
            <input type="checkbox" checked={handles} onChange={(e) => onHandles(e.target.checked)} style={{ accentColor: 'var(--accent)' }} data-sizes-handles />
            Show handles on the page (drag them to resize)
          </label>
        </div>
      )}
    </Section>
  )
}

/** A divider's slider, nudge buttons and snap points. */
function DividerSlider({ page, divider: d, room, onSet, fill = false }: { page: BookPage; divider: Divider; room: number; onSet: (id: string, v: number) => void; fill?: boolean }) {
  const snaps = pageSnaps(page, room, d.id)
  const step = d.id === 'grow' ? 1 : 1 / d.span
  const nudge = 4 * step
  const atPoint = snaps.find((p) => Math.abs(p.value - d.value) * d.span < 1)
  return (
    <div data-sizes-divider={d.id}>
      <div className="flex items-baseline gap-2">
        <span className="text-xs font-medium flex-1 min-w-0" style={{ color: 'var(--text-primary)' }}>{d.label}</span>
        <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }} data-sizes-value>
          {valueText(page, d, fill)}
        </span>
      </div>
      <div className="flex items-center gap-2 mt-1">
        <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} aria-label={`${d.label}: less`} disabled={d.value <= d.min + 1e-9} onClick={() => onSet(d.id, d.value - nudge)}>
          -
        </button>
        <input
          type="range"
          min={d.min}
          max={d.max}
          step={step}
          value={d.value}
          onChange={(e) => onSet(d.id, snapTo(Number(e.target.value), snaps, d.span))}
          className="flex-1 min-w-0"
          style={{ accentColor: 'var(--accent)' }}
          aria-label={d.label}
        />
        <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} aria-label={`${d.label}: more`} disabled={d.value >= d.max - 1e-9} onClick={() => onSet(d.id, d.value + nudge)}>
          +
        </button>
      </div>
      {snaps.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1">
          {snaps.map((p) => (
            <button
              key={p.label}
              className="px-2 py-0.5 rounded-full border text-[11px] cursor-pointer"
              style={{
                borderColor: atPoint === p ? 'var(--accent)' : 'var(--border-card)',
                color: atPoint === p ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              aria-pressed={atPoint === p}
              onClick={() => onSet(d.id, p.value)}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** DPI and crop loss of every photo on the page at its size now. */
function Readings({ book, page }: { book: Book; page: BookPage }) {
  const readings = photoReadings(book, page)
  return (
    <ul className="text-[11px] space-y-0.5" data-sizes-readings>
      {readings.map((r) => {
        const dpi = r.dpi !== null ? dpiFlag(r.dpi) : null
        const crop = r.crop ? cropFlag(r.crop, cropLimit(page)) : null
        return (
          <li key={r.photoId} className="flex flex-wrap items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <span>
              Photo {r.index + 1}: {r.dpi !== null ? `${Math.round(r.dpi)} DPI` : 'size unknown'}
              {r.crop ? `, ${Math.round(r.crop.lost * 100)}% cropped` : ''}
            </span>
            {dpi && <FlagChip flag={dpi} />}
            {crop && <FlagChip flag={crop} />}
          </li>
        )
      })}
    </ul>
  )
}
