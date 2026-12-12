import { useMemo, useState, type ReactNode } from 'react'
import { format, parse } from 'date-fns'
import { photoThumbUrl } from '../lib/helpers'
import { useJournalPhotos } from '../hooks/useBooks'
import { CropControl } from './CropControl'
import { ScaledCover } from './ScaledPage'
import { useElementWidth } from './useElementWidth'
import { bookPhotoAsPhoto, type BookEntry, type BookPhoto, type ItemView } from './model'
import { coverLook, coverPhotos, storedLook, type CoverLook, type CoverPhotoChoice } from './cover'
import { COVER_STRENGTH_DEFAULT, COVER_STRENGTH_MAX, type CoverData } from './layouts/cover'
import type { CoverStyle } from './layouts'
import type { BookPhotoRow } from '../types'

/**
 * Book settings, "Cover photos": the photo behind each cover (cover style B;
 * style A prints none), chosen from the book's journal photos, its own
 * photos (imports) or any day of the journal, with the focal point dragged
 * on the photo, how strongly it shows (0 to 60 percent, 15 before anyone
 * sets it) and "No photo". Everything lives in book_books.cover_choice
 * (photo_id, back_photo_id, front, back, style) and saves with the form.
 */

type Side = 'front' | 'back'
type Source = 'journal' | 'book' | 'date'

const ID_KEY = { front: 'photo_id', back: 'back_photo_id' } as const
const GROUPS_PER_PAGE = 30

interface Group {
  key: string
  label: string
  photos: BookPhoto[]
}

function dayLabel(d: string): string {
  return d ? format(parse(d, 'yyyy-MM-dd', new Date()), 'EEE, MMM d, yyyy') : 'Undated'
}

function byDay(photos: BookPhoto[]): Group[] {
  const out = new Map<string, BookPhoto[]>()
  for (const p of photos) {
    const list = out.get(p.entry_date) ?? []
    list.push(p)
    out.set(p.entry_date, list)
  }
  return [...out.entries()]
    .sort(([a], [b]) => (a && b ? a.localeCompare(b) : a ? -1 : 1))
    .map(([d, list]) => ({ key: d || 'undated', label: dayLabel(d), photos: list }))
}

export function CoverPhotos({
  value,
  onChange,
  cover,
  style,
  themeStyle,
  views,
  entries,
  bookPhotos,
  photoById,
  onPicked,
  firstDate,
}: {
  value: CoverPhotoChoice
  onChange: (next: CoverPhotoChoice) => void
  /** The covers as they print with these choices (and the form's wording). */
  cover: CoverData
  style: CoverStyle
  /** The theme's cover before anyone picks one. */
  themeStyle: CoverStyle
  views: ItemView[]
  entries: BookEntry[]
  bookPhotos: BookPhotoRow[]
  /** Every photo the book knows, plus any picked here. */
  photoById: Map<string, BookPhoto>
  /** A photo picked from outside the book (By date), so the preview can show it before saving. */
  onPicked: (photo: BookPhoto) => void
  /** Where By date starts. */
  firstDate: string
}) {
  const [side, setSide] = useState<Side>('front')
  const [picking, setPicking] = useState(false)
  const resolved = coverPhotos(value, views, photoById)
  const look = coverLook(value[side])
  const photo = resolved[side]
  const auto = side === 'front' ? resolved.autoFront : resolved.autoBack
  const mode = look.none ? 'none' : auto ? 'auto' : 'chosen'

  const setLook = (next: CoverLook, extra: Partial<CoverPhotoChoice> = {}) => onChange({ ...value, ...extra, [side]: storedLook(next) })
  const pick = (p: BookPhoto) => {
    onPicked(p)
    setLook({ ...look, focalX: 0.5, focalY: 0.5, none: false }, { [ID_KEY[side]]: p.id })
    setPicking(false)
  }
  const setAuto = () => setLook({ ...look, focalX: 0.5, focalY: 0.5, none: false }, { [ID_KEY[side]]: null })
  const setNone = () => {
    setLook({ ...look, none: true })
    setPicking(false)
  }

  const [previewRef, previewWidth] = useElementWidth<HTMLDivElement>()
  const gap = 10
  const size = Math.max(110, Math.min(220, Math.floor((previewWidth - gap) / 2)))

  return (
    <div className="space-y-3" data-cover-photos>
      <div>
        <div className="text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Cover style</div>
        <div className="flex gap-2">
          {(['b', 'a'] as const).map((s) => {
            const on = style === s
            return (
              <button
                key={s}
                type="button"
                onClick={() => onChange({ ...value, style: s })}
                aria-pressed={on}
                className="flex-1 py-2 px-2 rounded-lg text-xs font-medium border cursor-pointer"
                style={{
                  borderColor: on ? 'var(--accent)' : 'var(--border-card)',
                  backgroundColor: on ? 'var(--accent)' : 'transparent',
                  color: on ? 'white' : 'var(--text-primary)',
                }}
              >
                {s === 'b' ? 'B: script, faint photo behind' : 'A: classic, no photo'}
                {s === themeStyle ? ' (theme default)' : ''}
              </button>
            )
          })}
        </div>
        {style === 'a' && (
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
            Cover A prints no photo as designed. The choices below print with cover B, and on cover A once its photo strength is raised (Preview, tap the cover: Cover look).
          </p>
        )}
      </div>

      <div className="flex flex-col md:flex-row gap-4">
        <div className="flex-1 min-w-0 space-y-3">
          <div className="flex gap-1.5" role="tablist">
            {(['front', 'back'] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={side === s}
                onClick={() => {
                  setSide(s)
                  setPicking(false)
                }}
                className="px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: side === s ? 'var(--accent)' : 'transparent',
                  color: side === s ? 'white' : 'var(--text-secondary)',
                  border: `1px solid ${side === s ? 'var(--accent)' : 'var(--border-card)'}`,
                }}
              >
                {s === 'front' ? 'Front cover' : 'Back cover'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <div
              className="w-14 h-14 rounded-lg overflow-hidden flex-shrink-0 flex items-center justify-center"
              style={{ backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-card)' }}
            >
              {photo && !look.none ? (
                <img src={photoThumbUrl(photo)} alt="" className="w-full h-full object-cover" decoding="async" />
              ) : (
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>None</span>
              )}
            </div>
            <div className="text-xs min-w-0" style={{ color: 'var(--text-secondary)' }} data-cover-mode={mode}>
              {mode === 'none'
                ? 'No photo on this cover.'
                : !photo
                  ? 'Automatic, but the book has no photos yet.'
                  : `${auto ? 'Automatic: ' : ''}${photo.book_photo ? 'book photo' : 'journal photo'}${photo.entry_date ? `, ${dayLabel(photo.entry_date)}` : ''}`}
              {mode === 'auto' && photo && (
                <div style={{ color: 'var(--text-muted)' }}>
                  {side === 'front' ? "The first day's main photo." : "The last day's main photo."}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <ChoiceButton on={picking} onClick={() => setPicking(!picking)}>
              {picking ? 'Close photos' : 'Choose photo'}
            </ChoiceButton>
            <ChoiceButton on={mode === 'auto'} onClick={setAuto}>Automatic</ChoiceButton>
            <ChoiceButton on={mode === 'none'} onClick={setNone}>No photo</ChoiceButton>
          </div>

          {picking && (
            <PhotoPicker
              entries={entries}
              bookPhotos={bookPhotos}
              selectedId={photo?.id ?? null}
              onPick={pick}
              firstDate={photo?.entry_date || firstDate}
            />
          )}

          {photo && !look.none && (
            <>
              <div>
                <div className="text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Focal point</div>
                <CropControl
                  key={`${side}:${photo.id}`}
                  photo={photo}
                  slotIn={{ w: 1, h: 1 }}
                  value={{ focalX: look.focalX, focalY: look.focalY, zoom: 1 }}
                  // Moving the focal point of an automatic photo pins that photo, so the point stays with it.
                  onChange={(v) => setLook({ ...look, focalX: v.focalX, focalY: v.focalY }, auto ? { [ID_KEY[side]]: photo.id } : {})}
                  maxSize={240}
                  focalOnly
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>
                  <span>Faint</span>
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }} data-cover-strength>
                    Strength {look.strength}%{look.strength === COVER_STRENGTH_DEFAULT ? ' (default)' : ''}
                  </span>
                  <span>Strong</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={COVER_STRENGTH_MAX}
                  step={1}
                  value={look.strength}
                  onChange={(e) => setLook({ ...look, strength: Number(e.target.value) })}
                  className="w-full cursor-pointer"
                  style={{ accentColor: 'var(--accent)' }}
                  aria-label="Photo strength"
                />
                {look.strength === 0 && (
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>At 0 the photo does not show.</p>
                )}
              </div>
            </>
          )}
        </div>

        <div ref={previewRef} className="md:w-[420px] md:flex-shrink-0 md:self-start md:sticky md:top-4">
          {previewWidth > 0 && (
            <div className="flex" style={{ gap }}>
              {(['front', 'back'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSide(s)}
                  className="cursor-pointer text-left"
                  aria-label={s === 'front' ? 'Edit the front cover photo' : 'Edit the back cover photo'}
                  data-cover-preview={s}
                >
                  <div style={{ outline: side === s ? '2px solid var(--accent)' : 'none', outlineOffset: 2 }}>
                    <ScaledCover which={s} style={style} cover={cover} size={size} />
                  </div>
                  <div className="text-[11px] mt-1 text-center" style={{ color: side === s ? 'var(--accent)' : 'var(--text-muted)' }}>
                    {s === 'front' ? 'Front cover' : 'Back cover'}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function ChoiceButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className="px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer"
      style={{
        borderColor: on ? 'var(--accent)' : 'var(--border-card)',
        color: on ? 'var(--accent)' : 'var(--text-primary)',
        backgroundColor: on ? 'rgba(107,92,165,0.08)' : 'transparent',
      }}
    >
      {children}
    </button>
  )
}

function PhotoPicker({
  entries,
  bookPhotos,
  selectedId,
  onPick,
  firstDate,
}: {
  entries: BookEntry[]
  bookPhotos: BookPhotoRow[]
  selectedId: string | null
  onPick: (photo: BookPhoto) => void
  firstDate: string
}) {
  const [source, setSource] = useState<Source>('journal')
  const [date, setDate] = useState(firstDate)
  const [shown, setShown] = useState(GROUPS_PER_PAGE)
  const own = useMemo(() => bookPhotos.map(bookPhotoAsPhoto), [bookPhotos])
  const journal = useMemo(
    () =>
      byDay(
        entries.flatMap((e) =>
          [...e.photos].sort((a, b) => a.display_order - b.display_order).map((p) => ({ ...p, entry_date: e.entry_date })),
        ),
      ),
    [entries],
  )
  const dayQ = useJournalPhotos(source === 'date' && date ? date : null, source === 'date' && date ? date : null)
  const groups: Group[] =
    source === 'journal'
      ? journal
      : source === 'book'
        ? byDay(own)
        : date
          ? [
              ...(dayQ.data?.length ? [{ key: 'j', label: 'Journal photos', photos: dayQ.data }] : []),
              ...(own.some((p) => p.entry_date === date) ? [{ key: 'b', label: 'Book photos taken this day', photos: own.filter((p) => p.entry_date === date) }] : []),
            ]
          : []
  const empty =
    source === 'journal'
      ? 'No journal photos in this book yet.'
      : source === 'book'
        ? 'This book has no photos of its own yet. Import photos from the review screen.'
        : !date
          ? 'Pick a day.'
          : dayQ.isLoading
            ? 'Loading...'
            : 'No photos on this day.'

  return (
    <div className="rounded-lg border p-2" style={{ borderColor: 'var(--border-card)' }} data-cover-picker>
      <div className="flex gap-1.5 mb-2 flex-wrap">
        {(
          [
            ['journal', 'Journal photos'],
            ['book', 'Book photos'],
            ['date', 'By date'],
          ] as const
        ).map(([s, label]) => (
          <button
            key={s}
            type="button"
            onClick={() => {
              setSource(s)
              setShown(GROUPS_PER_PAGE)
            }}
            className="px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer border"
            style={{
              borderColor: source === s ? 'var(--accent)' : 'var(--border-card)',
              color: source === s ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            {label}
          </button>
        ))}
        {source === 'date' && (
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border px-2 py-1 text-xs"
            style={{ backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            aria-label="Day"
          />
        )}
      </div>
      <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
        {groups.length === 0 && <p className="text-xs py-4 text-center" style={{ color: 'var(--text-muted)' }}>{empty}</p>}
        {groups.slice(0, shown).map((g) => (
          <div key={g.key}>
            <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>{g.label}</div>
            <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(60px, 1fr))' }}>
              {g.photos.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onPick(p)}
                  className="aspect-square rounded overflow-hidden cursor-pointer"
                  style={{ outline: p.id === selectedId ? '3px solid #D4A24C' : 'none', outlineOffset: -3 }}
                  aria-label={`Use this photo${p.entry_date ? `, ${dayLabel(p.entry_date)}` : ''}`}
                  data-cover-pick={p.id}
                >
                  <img src={photoThumbUrl(p)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        ))}
        {groups.length > shown && (
          <button
            type="button"
            onClick={() => setShown(shown + GROUPS_PER_PAGE)}
            className="w-full py-2 text-xs font-medium cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            Show more days ({groups.length - shown} more)
          </button>
        )}
      </div>
    </div>
  )
}
