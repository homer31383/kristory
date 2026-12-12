import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { lazyRetry } from '../../lib/lazyRetry'
import type { CoverData } from '../layouts/cover'
import type { CoverStyle } from '../tokens'
import { Link } from 'react-router-dom'
import { useUpdateBook, type BookWording } from '../../hooks/useBooks'
import { WordingFields } from '../WordingForm'
import { wordingOf } from '../cover'
import { bookDateLine } from '../layouts/cover'
import { Section } from './parts'
import type { Book, BookAudience } from '../../types'
import { AudienceWording } from './VersionWording'
import { CoverReplace } from './CoverReplace'
import type { BookPhoto, ItemView } from '../model'
import type { BookPhotoRow } from '../../types'
import type { PanelUndo } from './panelUndo'
import type { FrontMatterState } from '../frontMatter'

// Photo-only covers: its own chunk, loaded when Book wording opens on a cover.
const CoverLookSection = lazyRetry(() => import('./CoverLook'))
// "Title and dedication on one page" (061): its own chunk too.
const FrontMatterSection = lazyRetry(() => import('./FrontMatter'))

/** What Cover photos (Replace photo on the covers) needs from the Preview. */
export interface CoverParts {
  views: ItemView[]
  photoById: Map<string, BookPhoto>
  bookPhotos: BookPhotoRow[]
  trayIds: Set<string>
  onUndoable: (undo: PanelUndo) => void
  /** The covers as they print (the version shown), for Cover look. */
  cover?: CoverData
  style?: CoverStyle
  /** "Title and dedication on one page" (061): the master's state, and the version shown with its own. */
  front?: FrontMatterState
  shownFront?: { name: string; state?: FrontMatterState }
}

/** Title and dedication (061), lazy; read only in a version. */
function FrontMatterPart({ book, covers, readOnly, onMaster }: { book: Book; covers?: CoverParts; readOnly: boolean; onMaster?: () => void }) {
  if (!covers) return null
  return (
    <Suspense fallback={<p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading...</p>}>
      <FrontMatterSection book={book} state={covers.front} shown={covers.shownFront} readOnly={readOnly} onMaster={onMaster} onUndoable={covers.onUndoable} />
    </Suspense>
  )
}

/** Cover look (photo-only covers), lazy; read only in a version. */
function CoverLookPart({ book, covers, readOnly, onMaster }: { book: Book; covers?: CoverParts; readOnly: boolean; onMaster?: () => void }) {
  if (!covers?.cover || !covers.style) return null
  return (
    <Suspense fallback={<p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading the cover look...</p>}>
      <CoverLookSection book={book} cover={covers.cover} style={covers.style} readOnly={readOnly} onMaster={onMaster} onUndoable={covers.onUndoable} />
    </Suspense>
  )
}

/** Cover photos while previewing a version: blocked like the other photo edits, with Switch to Master. */
function CoverBlocked({ onMaster }: { onMaster?: () => void }) {
  return (
    <Section title="Cover photos" name="cover-photos">
      <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }} data-cover-blocked>
        Cover photos are the master's. Replacing and swapping photos are blocked while you preview a version, so a change never reaches every
        version by mistake.
      </p>
      {onMaster && (
        <button
          onClick={onMaster}
          className="w-full rounded-lg text-sm font-medium cursor-pointer"
          style={{ minHeight: 44, background: 'var(--accent)', color: '#fff' }}
          data-switch-master
        >
          Switch to Master to edit
        </button>
      )}
    </Section>
  )
}

const SAVE_MS = 700

/** What book settings saves for these fields: trimmed, empty optional ones as null. */
function cleanWording(patch: Partial<BookWording>): Partial<BookWording> {
  const out: Partial<BookWording> = {}
  if ('cover_title' in patch) out.cover_title = patch.cover_title?.trim() || null
  if ('subtitle' in patch) out.subtitle = patch.subtitle?.trim() ?? ''
  if ('byline' in patch) out.byline = patch.byline?.trim() ?? ''
  if ('dedication' in patch) out.dedication = patch.dedication?.trim() || null
  if ('cover_date_line' in patch) out.cover_date_line = patch.cover_date_line == null ? null : patch.cover_date_line.trim()
  if ('author_marks' in patch) out.author_marks = patch.author_marks
  if ('cover_title_font' in patch) out.cover_title_font = patch.cover_title_font
  if ('cover_subtitle_script' in patch) out.cover_subtitle_script = patch.cover_subtitle_script
  return out
}

/**
 * "Book wording" in the preview panel, opened by a tap on a cover, the
 * title page or the dedication: the same fields as book settings (cover
 * title, subtitle, byline, date line, author marks, dedication), saved to
 * book_books 700 ms after the last change and when the panel closes (last
 * save wins). It belongs to the whole book, not a page, so Revert page
 * edits does not cover it. Previewing as an audience (Stage 4), it edits
 * that audience's own wording (054) instead; previewing as Everyone only, it
 * edits the master's, and says so.
 */
export function BookWordingPanel({
  book,
  audience,
  version,
  covers,
  onMaster,
}: {
  book: Book
  audience?: BookAudience | null
  version?: string | null
  covers?: CoverParts
  onMaster?: () => void
}) {
  if (audience) {
    return (
      <div className="space-y-4 min-w-0" data-panel-wording data-wording-audience={audience.id}>
        <Section title={`Wording for ${audience.name}`} name="wording">
          <p className="text-[11px] mb-3" style={{ color: 'var(--text-muted)' }}>
            Previewing as {audience.name}. These replace the master's cover wording and dedication in {audience.name}'s version only. The author
            marks, title font and cover photos are the master's.
          </p>
          <AudienceWording key={audience.id} book={book} audience={audience} />
        </Section>
        <FrontMatterPart book={book} covers={covers} readOnly onMaster={onMaster} />
        {covers && <CoverBlocked onMaster={onMaster} />}
        <CoverLookPart book={book} covers={covers} readOnly onMaster={onMaster} />
      </div>
    )
  }
  return <MasterWording book={book} version={version ?? null} covers={covers} onMaster={onMaster} />
}

function MasterWording({ book, version, covers, onMaster }: { book: Book; version: string | null; covers?: CoverParts; onMaster?: () => void }) {
  const update = useUpdateBook()
  const [value, setValue] = useState<BookWording>(() => wordingOf(book))
  const pending = useRef<Partial<BookWording> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { mutate } = update
  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const patch = pending.current
    pending.current = null
    if (patch) mutate({ id: book.id, patch: cleanWording(patch) })
  }, [mutate, book.id])
  // Closing the panel (or leaving) saves what is pending.
  useEffect(() => () => save(), [save])
  const onChange = (patch: Partial<BookWording>) => {
    setValue((v) => ({ ...v, ...patch }))
    pending.current = { ...pending.current, ...patch }
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(save, SAVE_MS)
  }

  return (
    <div className="space-y-4 min-w-0" data-panel-wording>
      <Section title="Book wording" name="wording">
        {version && (
          <p className="text-xs mb-2 rounded-lg px-3 py-2" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)' }} data-wording-master-note>
            Previewing as {version}, which uses the master's wording. A change here changes the master and every version without wording of its
            own.
          </p>
        )}
        <p className="text-[11px] mb-3" style={{ color: 'var(--text-muted)' }}>
          Prints on the front and back cover, the title page and the dedication page. It belongs to the whole book, so Revert page edits does not
          change it.
        </p>
        <WordingFields value={value} onChange={onChange} derivedDateLine={bookDateLine(book.date_from, book.date_to)} titlePlaceholder={book.title} />
        <p className="text-[11px] mt-2" style={{ color: update.isError ? '#B23A35' : 'var(--text-muted)' }} data-wording-status>
          {update.isError ? `Could not save: ${(update.error as Error).message}` : update.isPending ? 'Saving...' : update.isSuccess ? 'Saved.' : ''}
        </p>
      </Section>
      <FrontMatterPart book={book} covers={covers} readOnly={!!version} onMaster={onMaster} />
      {covers && (version ? <CoverBlocked onMaster={onMaster} /> : <CoverReplace book={book} {...covers} />)}
      <CoverLookPart book={book} covers={covers} readOnly={!!version} onMaster={onMaster} />
      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        The cover style and the back cover quote are in{' '}
        <Link to={`/book/${book.id}/settings`} className="underline" style={{ color: 'var(--accent)' }}>
          Book settings
        </Link>
        .
      </p>
    </div>
  )
}

/** A page with nothing to edit: a trip's chapter opener, or a blank page the book adds. */
export function PageNote({ kind, title, page }: { kind: 'trip' | 'blank'; title: string | null; page: number }) {
  return (
    <div className="space-y-4 min-w-0">
      <Section title={kind === 'trip' ? 'Trip chapter page' : 'Blank page'} name="note">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }} data-panel-note={kind}>
          {kind === 'trip'
            ? `Page ${page} opens the trip${title ? ` "${title}"` : ''}. The book makes this page from the trip in the journal (its name, dates and cover photo), so there is nothing to edit here.`
            : `Page ${page} is a blank page the book adds so a chapter starts on a right-hand page or the page count stays even. There is nothing to edit here.`}
        </p>
      </Section>
    </div>
  )
}
