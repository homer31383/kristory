/* Editor sections for the preview's edit panel, the book's only editor (see ItemEditorPanel). */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { thumbTurnStyle } from '../rotate'
import { addDays, endOfMonth, format, parse, startOfMonth } from 'date-fns'
import { useNavigate } from 'react-router-dom'
import { useJournalPhotos, useReplaceWithOriginal, useUploadBookPhotos } from '../../hooks/useBooks'
import RichTextEditor from '../../components/RichTextEditor'
import { CopySection } from './TextCopy'
import { setPageLayout } from '../pageLayouts'
import { photoThumbUrl, sanitizeHtml } from '../../lib/helpers'
import { sectionRich } from '../text'
import { LAYOUTS, matTone, type LayoutId } from '../catalog'
import type { CropValue } from '../crop'
import { CropControl } from '../CropControl'
import { AuthorBadge } from '../components'
import type { CoverData } from '../layouts'
import { ScaledPage } from '../ScaledPage'
import type { useTextFitter } from '../fit'
import { paginate, type BookPage } from '../paginate'
import { bookPhotoAsPhoto, bookPhotoKey, isBookPhotoId, type BookPhoto, type ItemSectionView, type ItemView } from '../model'
import { applyCrops, pageSlotInches, sectionHidden, snapToWords } from '../editing'
import type { Fields } from './useItemDraft'
import type { Book, BookCustomAuthor, BookHiddenRange, BookPhotoRow, BookPhotoSlot } from '../../types'

export const NEARBY_DAYS = 3

export const card = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }
export const smallButton =
  'px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'

export function Banner({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border text-xs" style={{ ...card, color: 'var(--text-primary)' }}>
      {children}
    </div>
  )
}

/**
 * A card in the panel. `name` names it for a tap on the page (data-panel-section,
 * src/book/editor/regions.ts): the preview scrolls to it and highlights it.
 */
export function Section({ title, right, children, name }: { title: string; right?: ReactNode; children: ReactNode; name?: string }) {
  return (
    <section className="rounded-xl border p-3" style={card} data-panel-section={name}>
      <div className="flex items-center gap-2 mb-2">
        <h2 className="text-sm font-semibold flex-1" style={{ color: 'var(--text-primary)' }}>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}

export function CustomTag() {
  return (
    <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0" style={{ backgroundColor: 'var(--accent)', color: 'white' }}>
      Custom
    </span>
  )
}

export const AUTHOR_CHOICES: { value: BookCustomAuthor; label: string }[] = [
  { value: 'none', label: 'No one' },
  { value: 'chris', label: 'Chris' },
  { value: 'krista', label: 'Krista' },
  { value: 'both', label: 'Both' },
]

export const fieldStyle = { backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }

/** A custom page's own words: title, date, author badge and text (book only, never the journal). */
export function CustomFields({
  chapter,
  value,
  onTitle,
  onDate,
  onShowDate,
  onAuthor,
  onBody,
}: {
  chapter: boolean
  value: Fields
  onTitle: (v: string | null) => void
  onDate: (v: string | null) => void
  onShowDate: (v: boolean) => void
  onAuthor: (v: BookCustomAuthor) => void
  onBody: (v: string | null) => void
}) {
  return (
    <Section title={chapter ? 'Chapter' : 'Page'} right={<CustomTag />} name="custom">
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
        {chapter
          ? 'A divider page on the right, like a trip opener: title, optional date and the first photo below.'
          : 'This page lives in the book only. It never shows in the journal or the Babory.'}
      </p>
      <div className="space-y-2">
        <input
          spellCheck
          lang="en-US"
          type="text"
          data-panel-field="custom-title"
          value={value.custom_title ?? ''}
          onChange={(e) => onTitle(e.target.value || null)}
          placeholder={chapter ? 'Chapter title' : 'Title (optional, shows in place of the date)'}
          className="w-full px-3 py-2 rounded-lg border text-sm"
          style={fieldStyle}
        />
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={value.custom_date ?? ''}
            onChange={(e) => onDate(e.target.value || null)}
            className="px-3 py-2 rounded-lg border text-sm"
            style={fieldStyle}
            aria-label="Date"
          />
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {value.custom_date ? 'Moves the page to that day.' : 'Optional. Without a date it stays where you put it.'}
          </span>
        </div>
        <label className="flex items-center gap-3 py-1 cursor-pointer select-none">
          <button
            type="button"
            role="switch"
            aria-checked={value.custom_show_date}
            onClick={() => onShowDate(!value.custom_show_date)}
            className="w-10 h-6 rounded-full relative flex-shrink-0 cursor-pointer transition-colors"
            style={{ backgroundColor: value.custom_show_date ? 'var(--accent)' : 'var(--border-card)' }}
          >
            <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all" style={{ left: value.custom_show_date ? 18 : 2 }} />
          </button>
          <span className="text-xs" style={{ color: 'var(--text-primary)' }}>Show date on page</span>
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {value.custom_show_date ? '' : value.custom_title?.trim() ? 'The title prints alone.' : 'The header prints empty.'}
          </span>
        </label>
        {!chapter && (
          <>
            <div className="flex gap-1.5">
              {AUTHOR_CHOICES.map((a) => (
                <button
                  key={a.value}
                  onClick={() => onAuthor(a.value)}
                  className="flex-1 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
                  style={{
                    borderColor: value.custom_author === a.value ? 'var(--accent)' : 'var(--border-card)',
                    backgroundColor: value.custom_author === a.value ? 'var(--accent)' : 'transparent',
                    color: value.custom_author === a.value ? 'white' : 'var(--text-primary)',
                  }}
                >
                  {a.label}
                </button>
              ))}
            </div>
            <div data-panel-field="custom-body">
              <RichTextEditor
                content={value.custom_body ?? ''}
                placeholder="Write the page. Paragraphs, bold and italic."
                onChange={(html) => {
                  const clean = sanitizeHtml(html)
                  onBody(sectionRich(clean).text ? clean : null)
                }}
              />
            </div>
          </>
        )}
      </div>
    </Section>
  )
}

// ── Photos ───────────────────────────────────────────────────────────────────

export function Thumb({ photo, size = 72, children }: { photo: BookPhoto | undefined; size?: number; children?: ReactNode }) {
  return (
    <div className="relative rounded-lg overflow-hidden flex-shrink-0" style={{ width: size, height: size, backgroundColor: 'var(--border-card)' }}>
      {photo && (
        <img src={photoThumbUrl(photo)} alt="" loading="lazy" decoding="async" draggable={false} className="w-full h-full object-cover" style={thumbTurnStyle(photo.turn)} />
      )}
      {children}
    </div>
  )
}

export function AddGrid({ photos, onAdd, empty }: { photos: BookPhoto[]; onAdd: (p: BookPhoto) => void; empty: string }) {
  if (photos.length === 0) return <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{empty}</p>
  return (
    <div className="flex flex-wrap gap-2">
      {photos.map((p) => (
        <button key={p.id} onClick={() => onAdd(p)} className="cursor-pointer text-left" title={p.entry_date ? `Add (${p.entry_date})` : 'Add'}>
          <Thumb photo={p}>
            <span className="absolute bottom-0 inset-x-0 text-[10px] text-white text-center py-0.5" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}>
              + {p.entry_date ? format(parse(p.entry_date, 'yyyy-MM-dd', new Date()), 'MMM d') : ''}
            </span>
          </Thumb>
        </button>
      ))}
    </div>
  )
}

/**
 * The item's photos, in order: select one to crop it, reorder, make hero,
 * remove from the book. Photos kept off the page (Remove from this page)
 * are listed apart under "Not on a page", with Put back.
 */
export function PhotoSelector({
  slots,
  photoById,
  selectedId,
  onSelect,
  leftOut,
  onMove,
  onRemove,
  onPutBack,
}: {
  slots: BookPhotoSlot[]
  photoById: Map<string, BookPhoto>
  selectedId: string | null
  onSelect: (id: string) => void
  /** Photos on pages left out of the book (050): shown dimmed, not selectable (Pages adds them back). */
  leftOut?: Set<string>
  /** Indexes in `slots` (photos off the page included). */
  onMove: (from: number, to: number) => void
  onRemove: (index: number) => void
  onPutBack: (photoId: string) => void
}) {
  const dragFrom = useRef<number | null>(null)
  // Positions in `slots`, so moves and removes keep the photos off the page where they are.
  const shown = slots.map((s, i) => ({ s, i })).filter((x) => !x.s.off)
  const off = slots.map((s, i) => ({ s, i })).filter((x) => x.s.off)
  return (
    <Section title="Photos" name="photos">
      <h3 className="text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
        In the book {shown.length > 0 && <span style={{ color: 'var(--text-muted)' }}>(first is the hero; tap one to crop it, drag or use the arrows to reorder)</span>}
      </h3>
      {shown.length === 0 && <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>No photos on this page. Add some below.</p>}
      <div className="flex flex-wrap gap-2 mb-2">
        {shown.map(({ s, i }, k) => {
          const photo = photoById.get(s.photo_id)
          const isSel = s.photo_id === selectedId
          const out = !!leftOut?.has(s.photo_id)
          return (
            <div
              key={s.photo_id}
              draggable
              onDragStart={() => (dragFrom.current = i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragFrom.current !== null) onMove(dragFrom.current, i)
                dragFrom.current = null
              }}
              className="flex flex-col items-center gap-1"
            >
              <button
                onClick={() => !out && onSelect(s.photo_id)}
                className={out ? 'rounded-lg cursor-default' : 'cursor-pointer rounded-lg'}
                style={{ outline: isSel ? '3px solid #D4A24C' : 'none', outlineOffset: 2, opacity: out ? 0.45 : 1 }}
                title={out ? 'On a page left out of the book (add it back under Pages)' : 'Crop this photo'}
                aria-pressed={isSel}
                aria-disabled={out || undefined}
                data-left-out-photo={out ? s.photo_id : undefined}
              >
                <Thumb photo={photo}>
                  {k === 0 && !out && (
                    <span className="absolute top-1 left-1 text-[10px] px-1.5 rounded-full text-white" style={{ backgroundColor: 'var(--accent)' }}>
                      Hero
                    </span>
                  )}
                  {out && (
                    <span className="absolute bottom-1 left-1 text-[10px] px-1.5 rounded-full text-white" style={{ backgroundColor: '#B23A35' }}>
                      Left out
                    </span>
                  )}
                </Thumb>
              </button>
              <div className="flex gap-1">
                <IconButton label="Move earlier" disabled={k === 0} onClick={() => onMove(i, shown[k - 1].i)}>‹</IconButton>
                <IconButton label="Make hero" disabled={k === 0} onClick={() => onMove(i, shown[0].i)}>★</IconButton>
                <IconButton label="Remove from the book" onClick={() => onRemove(i)}>×</IconButton>
                <IconButton label="Move later" disabled={k === shown.length - 1} onClick={() => onMove(i, shown[k + 1].i)}>›</IconButton>
              </div>
            </div>
          )
        })}
      </div>
      {off.length > 0 && (
        <div data-off-page className="mb-2">
          <h3 className="text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            Not on a page <span style={{ color: 'var(--text-muted)' }}>(kept with this entry, not printed)</span>
          </h3>
          <div className="flex flex-wrap gap-2">
            {off.map(({ s, i }) => (
              <div key={s.photo_id} className="flex flex-col items-center gap-1" data-off-photo={s.photo_id}>
                <div style={{ opacity: 0.55 }}>
                  <Thumb photo={photoById.get(s.photo_id)} />
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={() => onPutBack(s.photo_id)}
                    className="px-2 h-7 rounded-md border text-[11px] cursor-pointer"
                    style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', backgroundColor: 'var(--input-bg)' }}
                    data-put-back={s.photo_id}
                  >
                    Put back
                  </button>
                  <IconButton label="Remove from the book" onClick={() => onRemove(i)}>×</IconButton>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Removing a photo only takes it out of the book; it stays in the journal.
      </p>
    </Section>
  )
}

/** Photos to add: the rest of this entry, the book's own photos (and upload), nearby days, the library by month. */
export function AddPhotos({
  bookId,
  custom,
  entryDate,
  entryPhotos,
  bookPhotos,
  slots,
  usedElsewhere,
  onAdd,
  onAddMany,
}: {
  bookId: string
  custom: boolean
  entryDate: string | null
  entryPhotos: BookPhoto[]
  bookPhotos: BookPhotoRow[]
  slots: BookPhotoSlot[]
  /** Photo ids ("b:<id>" for book photos) the book's other items use: book photos not among them are in the tray. */
  usedElsewhere: Set<string>
  onAdd: (photo: BookPhoto) => void
  onAddMany: (photos: BookPhoto[]) => void
}) {
  const used = new Set(slots.map((s) => s.photo_id))
  const day = entryDate ? parse(entryDate, 'yyyy-MM-dd', new Date()) : null
  const nearbyQ = useJournalPhotos(
    day ? format(addDays(day, -NEARBY_DAYS), 'yyyy-MM-dd') : null,
    day ? format(addDays(day, NEARBY_DAYS), 'yyyy-MM-dd') : null,
  )
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [month, setMonth] = useState(() => (entryDate ? entryDate.slice(0, 7) : format(new Date(), 'yyyy-MM')))
  const monthDay = parse(`${month}-01`, 'yyyy-MM-dd', new Date())
  const monthOk = !Number.isNaN(monthDay.getTime())
  const libraryQ = useJournalPhotos(
    libraryOpen && monthOk ? format(startOfMonth(monthDay), 'yyyy-MM-dd') : null,
    libraryOpen && monthOk ? format(endOfMonth(monthDay), 'yyyy-MM-dd') : null,
  )
  const upload = useUploadBookPhotos(bookId)
  const fileRef = useRef<HTMLInputElement>(null)
  const unusedBook = bookPhotos.filter((r) => !r.left_out).map(bookPhotoAsPhoto).filter((p) => !used.has(p.id))
  // The photo tray: book photos no page uses. The others are on another page already (adding one prints it twice).
  const inTray = unusedBook.filter((p) => !usedElsewhere.has(p.id))
  const onOther = unusedBook.filter((p) => usedElsewhere.has(p.id))
  const trayDated = inTray.filter((p) => !!bookPhotos.find((r) => bookPhotoKey(r.id) === p.id)?.taken_at).length
  const navigate = useNavigate()

  const unusedOwn = entryPhotos.filter((p) => !used.has(p.id)).sort((a, b) => a.display_order - b.display_order)
  const nearby = (nearbyQ.data ?? []).filter((p) => p.entry_date !== entryDate && !used.has(p.id))
  const library = (libraryQ.data ?? []).filter((p) => !used.has(p.id))

  return (
    <Section title="Add photos" name="add-photos">
      {!custom && (
        <>
          <h3 className="text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>From this entry</h3>
          <div className="mb-3">
            <AddGrid photos={unusedOwn} onAdd={onAdd} empty="Every photo from this entry is in the book." />
          </div>
        </>
      )}

      <div className="flex items-center gap-2 mb-1.5">
        <h3 className="text-xs font-medium flex-1" style={{ color: 'var(--text-secondary)' }} data-tray-heading>
          In the tray ({inTray.length})
        </h3>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length)
              upload.mutate(files, {
                onSuccess: (rows) => {
                  const added = rows.map(bookPhotoAsPhoto)
                  if (added.length) onAddMany(added)
                },
              })
          }}
        />
        <button onClick={() => fileRef.current?.click()} disabled={upload.isPending} className={smallButton} style={{ borderColor: 'var(--border-card)' }}>
          {upload.isPending ? 'Uploading...' : 'Add from device'}
        </button>
      </div>
      <div className="mb-3" data-tray-photos>
        <AddGrid photos={inTray} onAdd={onAdd} empty="Book photos on no page show here: photos added from a device, and imports left in the photo tray." />
        {upload.isError && <p className="text-[11px] mt-1" style={{ color: '#B23A35' }}>{(upload.error as Error).message}</p>}
        {trayDated > 0 && (
          <button
            onClick={() => navigate(`/book/${bookId}/place-tray`)}
            className={`${smallButton} mt-2`}
            style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}
            data-place-tray
          >
            Place tray photos on their days ({trayDated})
          </button>
        )}
      </div>
      {onOther.length > 0 && (
        <>
          <h3 className="text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>On other pages ({onOther.length})</h3>
          <div className="mb-3" data-other-photos>
            <AddGrid photos={onOther} onAdd={onAdd} empty="" />
          </div>
        </>
      )}

      <h3 className="text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Nearby days</h3>
      <div className="mb-3">
        {nearbyQ.isLoading ? (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading...</p>
        ) : (
          <AddGrid photos={nearby} onAdd={onAdd} empty={`No other photos within ${NEARBY_DAYS} days.`} />
        )}
      </div>

      <div className="flex items-center gap-2 mb-1.5">
        <h3 className="text-xs font-medium flex-1" style={{ color: 'var(--text-secondary)' }}>Library</h3>
        {libraryOpen && (
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="px-2 py-1 rounded-lg border text-xs"
            style={{ backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
          />
        )}
        <button onClick={() => setLibraryOpen(!libraryOpen)} className={smallButton} style={{ borderColor: 'var(--border-card)' }}>
          {libraryOpen ? 'Hide' : 'Browse by month'}
        </button>
      </div>
      {libraryOpen &&
        (libraryQ.isLoading ? (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading...</p>
        ) : (
          <AddGrid photos={library} onAdd={onAdd} empty="No journal photos that month." />
        ))}
    </Section>
  )
}

export function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="w-7 h-7 rounded-md border text-sm leading-none cursor-pointer disabled:opacity-30 disabled:cursor-default"
      style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', backgroundColor: 'var(--input-bg)' }}
    >
      {children}
    </button>
  )
}

export function CropPanel({
  photo,
  photoId,
  pages,
  crop,
  onChange,
  book,
  isHero,
}: {
  photo: BookPhoto | null
  photoId: string
  pages: BookPage[]
  crop: CropValue
  onChange: (c: CropValue) => void
  book: Book
  isHero: boolean
}) {
  const replace = useReplaceWithOriginal()
  const fileRef = useRef<HTMLInputElement>(null)
  const page = pages.find((p) => p.photoIds.includes(photoId))
  const slotIn = page ? pageSlotInches(book, page, page.photoIds.indexOf(photoId)) : null

  return (
    <Section title="Crop" name="crop">
      {!photo ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading the photo...</p>
      ) : !page || !slotIn ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>This photo is not placed on a page yet.</p>
      ) : (
        <>
          <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
            Page {page.number}, {LAYOUTS[page.layout].label}. Tap or drag to choose what stays in view; slide toward Whole photo to show
            more of it on a {matTone(page.layout) === 'light' ? 'white' : 'navy'} mat.
          </p>
          <CropControl photo={photo} slotIn={slotIn} value={crop} onChange={onChange} />
        </>
      )}

      {photo && isHero && !photo.print_path && !isBookPhotoId(photo.id) && (
        <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--border-divider)' }}>
          <p className="text-[11px] mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            This photo was saved before print copies. Pick the original file to print it sharper; the journal photo stays as it is.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) replace.mutate({ photo, file })
            }}
          />
          <button onClick={() => fileRef.current?.click()} disabled={replace.isPending} className={smallButton} style={{ borderColor: 'var(--border-card)' }}>
            {replace.isPending ? 'Making print copy...' : 'Replace with original'}
          </button>
          {replace.isError && <p className="text-[11px] mt-1" style={{ color: '#B23A35' }}>{(replace.error as Error).message}</p>}
          {replace.isSuccess && <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>Print copy saved.</p>}
        </div>
      )}
    </Section>
  )
}

// ── Layout ───────────────────────────────────────────────────────────────────

export function LayoutPicker({
  view,
  book,
  fit,
  crops,
  cover,
  value,
  onChange,
  fits,
  children,
  templates,
  gallery,
  title = 'Layout',
  seg = 0,
}: {
  title?: string
  /** The segment (044) whose first page this picks for; 0 uses layout_override, later ones page_layouts. */
  seg?: number
  view: ItemView
  book: Book
  fit: ReturnType<typeof useTextFitter>
  crops: Map<string, CropValue>
  cover: CoverData
  value: LayoutId | null
  onChange: (id: LayoutId | null) => void
  /** Layouts with a slot for every photo meant for this page (src/book/layoutChoice.ts layoutGroups()). */
  fits: LayoutId[]
  /** The rows for layouts with fewer or more slots (LayoutMismatch). */
  children?: ReactNode
  /** The All templates button, or the note when the page has no photo. */
  templates?: ReactNode
  /** The All templates gallery: shown in place of the Fits row and the note under it. */
  gallery?: ReactNode
}) {
  const options = useMemo(() => {
    const pageWith = (id: LayoutId | null) => {
      const item =
        seg === 0
          ? { ...view.item, included: true, layout_override: id }
          : { ...view.item, included: true, page_layouts: setPageLayout(view.item.page_layouts ?? [], seg, 0, id, 0) }
      const page = paginate(book, [{ ...view, item }], null, fit).pages.find(
        (p) => p.kind === 'entry' && p.itemIds.includes(view.item.id) && (p.seg ?? 0) === seg && (p.segPage ?? 0) === 0,
      )
      return page ? applyCrops(page, crops) : null
    }
    return [null, ...fits].map((id) => ({ id, page: pageWith(id) }))
  }, [view, book, fit, crops, fits, seg])

  return (
    <Section title={title} name="layout">
      {templates}
      {gallery ? (
        <>
          {children}
          {gallery}
        </>
      ) : (
        <>
          <div className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
            Fits these photos
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1" data-fits-photos>
            {options.map(({ id, page }) => {
              const active = id === value
              const label = id ? LAYOUTS[id].label : `Auto${page ? ` (${LAYOUTS[page.layout].label})` : ''}`
              return (
                <button
                  key={id ?? 'auto'}
                  onClick={() => onChange(id)}
                  className="flex flex-col items-center gap-1 cursor-pointer flex-shrink-0"
                  style={{ width: 120 }}
                >
                  <div className="rounded" style={{ outline: active ? '2px solid var(--accent)' : 'none', outlineOffset: 3 }}>
                    {page ? <ScaledPage page={page} cover={cover} size={120} /> : <div style={{ width: 120, height: 120 }} />}
                  </div>
                  <span className="text-[11px] text-center leading-tight" style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)' }}>
                    {label}
                  </span>
                </button>
              )
            })}
          </div>
          {children}
          <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
            Fits these photos has a slot for every photo on this page and applies at once. Fewer and more slots show what happens to each photo before you apply. Text that does not fit continues on the next page.
          </p>
        </>
      )}
    </Section>
  )
}

// ── Text ─────────────────────────────────────────────────────────────────────

export type HideChange = { hide: { start: number; end: number } } | { restore: { start: number; end: number } }

export function offsetIn(node: Node | null, offset: number): { sectionId: string; at: number } | null {
  const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null)
  const span = el?.closest<HTMLElement>('[data-start]')
  const section = el?.closest<HTMLElement>('[data-section-id]')
  if (!span || !section) return null
  const at = Number(span.dataset.start) + (node?.nodeType === Node.TEXT_NODE ? offset : 0)
  return { sectionId: section.dataset.sectionId!, at }
}

/** What TextEditor does with a section's book-only copy (042). */
export interface CopyActions {
  onEditText: (sectionId: string) => void
  onRevert: (sectionId: string) => void
  onKeep: (sectionId: string) => void
  onTakeJournal: (sectionId: string) => void
}

export function TextEditor({
  sections,
  hiddenText,
  onChange,
  copy,
}: {
  sections: ItemSectionView[]
  hiddenText: BookHiddenRange[]
  onChange: (sectionId: string, text: string, change?: HideChange) => void
  copy: CopyActions
}) {
  const [pending, setPending] = useState<{ sectionId: string; start: number; end: number } | null>(null)

  useEffect(() => {
    const onSel = () => {
      const sel = document.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return setPending(null)
      const a = offsetIn(sel.anchorNode, sel.anchorOffset)
      const b = offsetIn(sel.focusNode, sel.focusOffset)
      if (!a || !b || a.sectionId !== b.sectionId || a.at === b.at) return setPending(null)
      setPending({ sectionId: a.sectionId, start: Math.min(a.at, b.at), end: Math.max(a.at, b.at) })
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [])

  if (sections.length === 0) {
    return (
      <Section title="Text" name="text">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No text from the chosen authors on this day.</p>
      </Section>
    )
  }

  return (
    <Section title="Text" name="text">
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
        Select words and tap Hide to leave them out of the book. Hidden words are struck through; tap them to put them back. Edit text
        rewrites the text for this book only. The journal is not changed.
      </p>
      <div className="space-y-4">
        {sections.map((s) => {
          if (s.copy) {
            return (
              <div key={s.section.id} data-panel-text={s.section.id}>
                <CopySection
                  view={s}
                  onEdit={() => copy.onEditText(s.section.id)}
                  onRevert={() => copy.onRevert(s.section.id)}
                  onKeep={() => copy.onKeep(s.section.id)}
                  onTakeJournal={() => copy.onTakeJournal(s.section.id)}
                />
              </div>
            )
          }
          const hidden = sectionHidden(s.text, s.section.id, hiddenText)
          return (
            <div key={s.section.id} data-panel-text={s.section.id}>
              <SectionText
                view={s}
                hidden={hidden}
                pending={pending?.sectionId === s.section.id ? pending : null}
                onHide={(span) => {
                  onChange(s.section.id, s.text, { hide: snapToWords(s.text, span.start, span.end) })
                  document.getSelection()?.removeAllRanges()
                  setPending(null)
                }}
                onRestore={(span) => onChange(s.section.id, s.text, { restore: span })}
                onAccept={() => onChange(s.section.id, s.text)}
              />
              <button className={`${smallButton} mt-2`} style={{ borderColor: 'var(--border-card)' }} onClick={() => copy.onEditText(s.section.id)}>
                Edit text
              </button>
            </div>
          )
        })}
      </div>
    </Section>
  )
}

export function SectionText({
  view,
  hidden,
  pending,
  onHide,
  onRestore,
  onAccept,
}: {
  view: ItemSectionView
  hidden: { start: number; end: number }[]
  pending: { start: number; end: number } | null
  onHide: (span: { start: number; end: number }) => void
  onRestore: (span: { start: number; end: number }) => void
  onAccept: () => void
}) {
  const { text } = view
  const parts: { start: number; end: number; hidden: boolean }[] = []
  let at = 0
  for (const h of hidden) {
    if (h.start > at) parts.push({ start: at, end: h.start, hidden: false })
    parts.push({ start: h.start, end: h.end, hidden: true })
    at = h.end
  }
  if (at < text.length) parts.push({ start: at, end: text.length, hidden: false })

  return (
    <div>
      <div className="flex items-center gap-2 mb-1">
        {view.author && <AuthorBadge author={view.author} size={18} />}
        <span className="text-xs font-medium flex-1" style={{ color: 'var(--text-secondary)' }}>
          {view.name} · {view.words} words in the book
        </span>
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => pending && onHide(pending)}
          disabled={!pending}
          className={smallButton}
          style={{ borderColor: 'var(--border-card)' }}
        >
          Hide selection
        </button>
      </div>
      {view.changed && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] mb-1.5 px-2 py-1.5 rounded-lg" style={{ backgroundColor: 'rgba(224,80,74,0.1)', color: '#B23A35' }}>
          This text was edited in the journal after passages were hidden. Check the struck-through parts.
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={onAccept}>
            Accept new text
          </button>
        </div>
      )}
      <div data-section-id={view.section.id} className="text-sm leading-relaxed whitespace-pre-wrap" style={{ fontFamily: 'Lora, Georgia, serif' }}>
        {parts.map((p) =>
          p.hidden ? (
            <span
              key={p.start}
              data-start={p.start}
              role="button"
              tabIndex={0}
              title="Hidden from the book. Tap to put back."
              onClick={() => onRestore({ start: p.start, end: p.end })}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onRestore({ start: p.start, end: p.end })}
              className="cursor-pointer"
              style={{ textDecoration: 'line-through', color: 'var(--text-muted)' }}
            >
              {text.slice(p.start, p.end)}
            </span>
          ) : (
            <span key={p.start} data-start={p.start}>
              {text.slice(p.start, p.end)}
            </span>
          ),
        )}
      </div>
    </div>
  )
}
