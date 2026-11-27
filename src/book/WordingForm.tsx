import { useState, type ReactNode } from 'react'
import { useElementWidth } from './useElementWidth'
import { BookDefs, type CoverData, type CoverStyle } from './layouts'
import { ScaledCover, ScaledPage } from './ScaledPage'
import type { BookPage } from './paginate'
import type { BookWording } from '../hooks/useBooks'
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
      <div>
        <Label>Cover title</Label>
        <input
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
      <div>
        <Label>Subtitle</Label>
        <input
          type="text"
          value={value.subtitle ?? ''}
          onChange={(e) => onChange({ subtitle: e.target.value })}
          placeholder="e.g. Our First Year"
          className="w-full rounded-xl border p-3 text-sm"
          style={inputStyle}
        />
      </div>
      <div>
        <Label>Byline</Label>
        <input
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
        <Label>Dedication</Label>
        <textarea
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

/** Front cover, title page, dedication (when filled in) and back cover, live. */
export function WordingPreview({ cover, style }: { cover: CoverData; style: CoverStyle }) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const count = cover.dedication ? 4 : 3
  const gap = 10
  const size = Math.max(90, Math.min(220, Math.floor((width - gap * (count - 1)) / count)))
  const items: { key: string; label: string; node: ReactNode }[] = [
    { key: 'front', label: 'Front cover', node: <ScaledCover which="front" style={style} cover={cover} size={size} /> },
    { key: 'title', label: 'Title page', node: <ScaledPage page={TITLE_PAGE} cover={cover} size={size} /> },
    ...(cover.dedication ? [{ key: 'ded', label: 'Page 3', node: <ScaledPage page={DEDICATION_PAGE} cover={cover} size={size} /> }] : []),
    { key: 'back', label: 'Back cover', node: <ScaledCover which="back" style={style} cover={cover} size={size} /> },
  ]
  return (
    <div ref={ref}>
      <BookDefs />
      <div className="flex flex-wrap" style={{ gap }}>
        {width > 0 &&
          items.map((it) => (
            <div key={it.key}>
              {it.node}
              <div className="text-[11px] mt-1 text-center" style={{ color: 'var(--text-muted)' }}>{it.label}</div>
            </div>
          ))}
      </div>
    </div>
  )
}
