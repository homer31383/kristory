import { useMemo, useState, type ReactNode } from 'react'
import { useElementWidth } from './useElementWidth'
import { BookDefs, type CoverData, type CoverStyle } from './layouts'
import { ScaledCover, ScaledPage } from './ScaledPage'
import { paginate, type BookPage } from './paginate'
import { buildItemView, type BookEntry } from './model'
import { AUTHOR_MARKS_OPTIONS, DEFAULT_THEME, FONT, type AuthorMarks } from './tokens'
import { TITLE_FONT_OPTIONS, titleFont } from './scriptFit'
import { PreviewBoundary } from '../components/ErrorBoundary'
import type { BookWording } from '../hooks/useBooks'
import type { Book, BookItem } from '../types'
import './fonts.css'

/**
 * The fields a book prints on its covers, title page and dedication, shared
 * by book setup (BookBuilder) and the book settings screen, and a live
 * preview of the pages they change.
 */

const inputStyle = {
  backgroundColor: 'var(--input-bg)',
  borderColor: 'var(--border-card)',
  color: 'var(--text-primary)',
}

type DateMode = 'auto' | 'custom' | 'none'

function dateMode(v: string | null): DateMode {
  return v == null ? 'auto' : v.trim() === '' ? 'none' : 'custom'
}

function Label({ children }: { children: ReactNode }) {
  return <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>{children}</label>
}

export function WordingFields({
  value,
  onChange,
  derivedDateLine,
  titlePlaceholder,
}: {
  value: BookWording
  onChange: (patch: Partial<BookWording>) => void
  /** What the date line says on Auto. */
  derivedDateLine: string
  /** Shown in an empty cover title field: the wordmark then uses the book's name. */
  titlePlaceholder: string
}) {
  // Kept here, not read back from the value: an empty custom line saves as '' (none).
  const [mode, setModeState] = useState<DateMode>(() => dateMode(value.cover_date_line))
  const setMode = (m: DateMode) => {
    setModeState(m)
    onChange({ cover_date_line: m === 'auto' ? null : m === 'none' ? '' : value.cover_date_line?.trim() || derivedDateLine })
  }

  return (
    <div className="space-y-3">
      <div data-wording-field="cover">
        <Label>Cover title</Label>
        <input
          spellCheck
          lang="en-US"
          type="text"
          value={value.cover_title ?? ''}
          onChange={(e) => onChange({ cover_title: e.target.value || null })}
          placeholder={titlePlaceholder}
          className="w-full rounded-xl border p-3 text-sm"
          style={inputStyle}
        />
        <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
          The big script title. Its first letter is the large initial; a leading "The" sits small above.
        </p>
      </div>
      <div data-wording-field="title">
        <Label>Subtitle</Label>
        <input
          spellCheck
          lang="en-US"
          type="text"
          value={value.subtitle ?? ''}
          onChange={(e) => onChange({ subtitle: e.target.value })}
          placeholder="e.g. Our First Year"
          className="w-full rounded-xl border p-3 text-sm"
          style={inputStyle}
        />
      </div>
      <TitleFontField value={value} onChange={onChange} />
      <div>
        <Label>Byline</Label>
        <input
          spellCheck
          lang="en-US"
          type="text"
          value={value.byline ?? ''}
          onChange={(e) => onChange({ byline: e.target.value })}
          placeholder="Leave empty for no byline"
          className="w-full rounded-xl border p-3 text-sm"
          style={inputStyle}
        />
      </div>
      <div>
        <Label>Cover date line</Label>
        <div className="flex gap-2 mb-2">
          {(['auto', 'custom', 'none'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className="flex-1 py-2 rounded-lg text-xs font-medium border cursor-pointer"
              style={{
                borderColor: mode === m ? 'var(--accent)' : 'var(--border-card)',
                backgroundColor: mode === m ? 'var(--accent)' : 'transparent',
                color: mode === m ? 'white' : 'var(--text-primary)',
              }}
            >
              {m === 'auto' ? 'From the dates' : m === 'custom' ? 'My own' : 'None'}
            </button>
          ))}
        </div>
        {mode === 'auto' && (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {derivedDateLine ? `Prints "${derivedDateLine}".` : 'This book has no dates, so no date line prints.'}
          </p>
        )}
        {mode === 'custom' && (
          <input
            spellCheck
            lang="en-US"
            type="text"
            value={value.cover_date_line ?? ''}
            onChange={(e) => onChange({ cover_date_line: e.target.value })}
            placeholder="e.g. Summer 2025"
            className="w-full rounded-xl border p-3 text-sm"
            style={inputStyle}
          />
        )}
      </div>
      <div>
        <Label>Author marks</Label>
        <div className="grid grid-cols-3 gap-2">
          {AUTHOR_MARKS_OPTIONS.map((o) => {
            const on = value.author_marks === o.value
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => onChange({ author_marks: o.value })}
                aria-pressed={on}
                className="py-2 px-2 rounded-lg text-xs font-medium border cursor-pointer text-left"
                style={{
                  borderColor: on ? 'var(--accent)' : 'var(--border-card)',
                  backgroundColor: on ? 'var(--accent)' : 'transparent',
                  color: on ? 'white' : 'var(--text-primary)',
                }}
              >
                {o.label}
              </button>
            )
          })}
        </div>
        <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
          {AUTHOR_MARKS_OPTIONS.find((o) => o.value === value.author_marks)?.hint}. See the inside page in the preview.
        </p>
      </div>
      <div data-wording-field="dedication">
        <Label>Dedication</Label>
        <textarea
          spellCheck
          lang="en-US"
          value={value.dedication ?? ''}
          onChange={(e) => onChange({ dedication: e.target.value })}
          rows={3}
          placeholder="Optional. When filled in, it prints on page 3."
          className="w-full rounded-xl border p-3 text-sm"
          style={inputStyle}
        />
      </div>
    </div>
  )
}

/**
 * "Title font" (058): Cover default (the cover's own lettering) or Date
 * heading script (Great Vibes), and "Use it for the subtitle too". The
 * master's choice; audience versions print it too. 44 px targets.
 */
function TitleFontField({ value, onChange }: { value: BookWording; onChange: (patch: Partial<BookWording>) => void }) {
  const font = titleFont(value.cover_title_font)
  const script = font === 'script'
  return (
    <div data-wording-field="title-font">
      <Label>Title font</Label>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Title font">
        {TITLE_FONT_OPTIONS.map((o) => {
          const on = font === o.value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              data-title-font={o.value}
              onClick={() => onChange({ cover_title_font: o.value })}
              className="px-3 rounded-lg border cursor-pointer text-left"
              style={{
                minHeight: 44,
                borderColor: on ? 'var(--accent)' : 'var(--border-card)',
                backgroundColor: on ? 'var(--accent)' : 'transparent',
                color: on ? 'white' : 'var(--text-primary)',
              }}
            >
              <span className="block text-xs font-medium">{o.label}</span>
              {o.value === 'script' && <span style={{ fontFamily: FONT.script, fontSize: 22, lineHeight: 1.1 }}>Kristory</span>}
            </button>
          )
        })}
      </div>
      <label
        className="flex items-center gap-3 mt-2 text-sm cursor-pointer"
        style={{ minHeight: 44, color: script ? 'var(--text-primary)' : 'var(--text-muted)' }}
        data-title-font-subtitle
      >
        <input
          type="checkbox"
          checked={script && value.cover_subtitle_script === true}
          disabled={!script}
          onChange={(e) => onChange({ cover_subtitle_script: e.target.checked })}
          style={{ width: 20, height: 20 }}
        />
        Use it for the subtitle too
      </label>
      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        {script
          ? 'The front cover title, and the back cover title on cover style A, in the script of the page date headings; a long title wraps to two lines and shrinks to stay inside the safe line. Cover style B already sets its subtitle and back cover title in this script. Every version of the book uses it.'
          : 'The cover as designed. Every version of the book uses the same font.'}
      </p>
    </div>
  )
}

function fixedPage(kind: 'title' | 'dedication'): BookPage {
  return {
    number: kind === 'title' ? 1 : 3,
    side: 'right',
    kind,
    layout: kind,
    itemIds: [],
    photoIds: [],
    photos: [],
    blocks: [],
    badges: [],
    facts: [],
    chapter: '',
  }
}

const TITLE_PAGE = fixedPage('title')
const DEDICATION_PAGE = fixedPage('dedication')

// A made-up day with both authors, paginated for real, so the preview shows
// exactly what the badges and rules look like under each setting.
const SAMPLE_ENTRY: BookEntry = {
  id: 'sample-entry',
  entry_date: '2025-07-17',
  sections: [
    {
      id: 'sample-c',
      user_id: 'sample-chris',
      content: '<p>We rode our bikes to the ferry and spent the afternoon on the beach on the far side of the island.</p>',
      updated_at: '',
      user: { id: 'sample-chris', name: 'Chris' },
    },
    {
      id: 'sample-k',
      user_id: 'sample-krista',
      content: '<p>Swam twice, then fell asleep in the sun. Ice cream on the way home.</p>',
      updated_at: '',
      user: { id: 'sample-krista', name: 'Krista' },
    },
  ],
  photos: [],
  tagged_items: [],
  trip_entries: [],
}

// A whole book row, typed without a cast, so a new column the pages read
// cannot be missing here (an earlier stand-in lacked trim_size and crashed).
const SAMPLE_BOOK: Book = {
  id: 'sample-book', title: 'Sample', date_from: null, date_to: null, trip_id: null, include_authors: 'both',
  trim_size: '7x7', bleed_in: 0.125, page_limit: 140, cover_choice: null, created_by: null, created_at: '', updated_at: '',
  cover_title: null, subtitle: '', byline: '', dedication: null, cover_date_line: '', theme: DEFAULT_THEME,
  entry_source: 'journal', author_marks: 'colors', show_photo_times: false, edge_safety: 'off', auto_templates: false, face_crops: false, arrange_photos: false, page_multiple: 2, page_min: null, price_per_page: null, cover_price: null,
  cover_title_font: 'cover', cover_subtitle_script: false,
}

export function samplePage(marks: AuthorMarks): BookPage | null {
  const book: Book = { ...SAMPLE_BOOK, author_marks: marks }
  const item: BookItem = {
    id: 'sample-item', book_id: '', entry_id: SAMPLE_ENTRY.id, kind: 'entry', sort_key: 0, included: true, done: false,
    split_authors: false, hero_photo_id: null, photo_ids: [], hidden_text: [], text_copy: [], page_layouts: [], page_breaks: [], seg_captions: [], photo_sizes: [], page_colors: [], left_out: [], combine: null, heading_title: null, heading_date: null, heading_hide_date: false, heading_source_hash: null, layout_override: null, caption_override: null,
    pin_side: null, updated_by: null, updated_at: '', custom_style: 'page', custom_date: null, custom_title: null, custom_show_date: true, added_by_hand: false,
    custom_author: 'none', custom_body: null,
  }
  const view = buildItemView(item, SAMPLE_ENTRY, book, new Map(), new Map())
  return paginate(book, [view], null, null).pages.find((p) => p.itemIds.includes(item.id)) ?? null
}

/** Front cover, title page, dedication (when filled in) and back cover, live. */
export function WordingPreview({ cover, style }: { cover: CoverData; style: CoverStyle }) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const sample = useMemo(() => samplePage(cover.marks), [cover.marks])
  const count = (cover.dedication ? 4 : 3) + (sample ? 1 : 0)
  const gap = 10
  const size = Math.max(90, Math.min(220, Math.floor((width - gap * (count - 1)) / count)))
  const items: { key: string; label: string; node: ReactNode }[] = [
    { key: 'front', label: 'Front cover', node: <ScaledCover which="front" style={style} cover={cover} size={size} /> },
    { key: 'title', label: 'Title page', node: <ScaledPage page={TITLE_PAGE} cover={cover} size={size} /> },
    ...(cover.dedication ? [{ key: 'ded', label: 'Page 3', node: <ScaledPage page={DEDICATION_PAGE} cover={cover} size={size} /> }] : []),
    { key: 'back', label: 'Back cover', node: <ScaledCover which="back" style={style} cover={cover} size={size} /> },
    ...(sample ? [{ key: 'inside', label: 'Inside page', node: <ScaledPage page={sample} cover={cover} size={size} /> }] : []),
  ]
  return (
    <div ref={ref}>
      <BookDefs />
      <div className="flex flex-wrap" style={{ gap }}>
        {width > 0 &&
          items.map((it) => (
            <div key={it.key}>
              <PreviewBoundary size={size}>{it.node}</PreviewBoundary>
              <div className="text-[11px] mt-1 text-center" style={{ color: 'var(--text-muted)' }}>{it.label}</div>
            </div>
          ))}
      </div>
    </div>
  )
}
