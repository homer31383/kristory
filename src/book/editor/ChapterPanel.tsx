import { useState } from 'react'
import { useCreateCustomItem } from '../../hooks/useBooks'
import { ADD_HERE_TYPES, addHerePlacement } from '../custom'
import { INTRO_MAX, LABEL_MAX, THUMBS_AUTO_ROWS, chapterGeometry, introHtml, introText, rowDate, withChapter, withLabel, type ChapterPageView } from '../chapterPage'
import type { BookChapterPage, BookItem } from '../../types'
import { CustomTag, Section, fieldStyle } from './parts'

/**
 * The Preview panel's chapter controls (lazy, through ItemEditorPanel):
 * "Add a page here" for every item, and a chapter page's own fields (059,
 * src/book/chapterPage.ts). Every target is 44 px, in the docked panel, the
 * phone's half sheet and expanded.
 */

const muted = { color: 'var(--text-muted)' }
const tall = { minHeight: 44 }
const choice = (on: boolean) => ({
  minHeight: 44,
  borderColor: on ? 'var(--accent)' : 'var(--border-card)',
  backgroundColor: on ? 'var(--accent)' : 'transparent',
  color: on ? 'white' : 'var(--text-primary)',
})
const button = 'px-3 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'

export function AddPageHere({
  bookId,
  itemId,
  items,
  pageCount,
  onAdded,
}: {
  bookId: string
  itemId: string
  items: BookItem[]
  /** How many pages this item prints on (the choice says "these pages" for more than one). */
  pageCount: number
  /** Opens the new page in the panel. */
  onAdded: (itemId: string) => void
}) {
  const create = useCreateCustomItem(bookId)
  const [where, setWhere] = useState<'before' | 'after'>('after')
  const [open, setOpen] = useState(false)
  const these = pageCount > 1 ? 'these pages' : 'this page'
  return (
    <Section title="Add a page here" name="add-page">
      {!open ? (
        <button className={button} style={{ ...tall, borderColor: 'var(--border-card)', color: 'var(--accent)' }} onClick={() => setOpen(true)} data-add-here>
          + Add a page here
        </button>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-1.5" role="radiogroup" aria-label="Where">
            {(['before', 'after'] as const).map((w) => (
              <button key={w} role="radio" aria-checked={where === w} className={`${button} flex-1`} style={choice(where === w)} onClick={() => setWhere(w)} data-add-here-where={w}>
                {w === 'before' ? `Before ${these}` : `After ${these}`}
              </button>
            ))}
          </div>
          <div className="grid gap-1.5">
            {ADD_HERE_TYPES.map((t) => (
              <button
                key={t.value}
                disabled={create.isPending}
                className="text-left px-3 py-2 rounded-lg border cursor-pointer disabled:opacity-50"
                style={{ ...tall, borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-page)' }}
                data-add-here-type={t.value}
                onClick={() =>
                  create.mutate(
                    { type: t.value, place: addHerePlacement(itemId, where), items },
                    {
                      onSuccess: (item) => {
                        setOpen(false)
                        onAdded(item.id)
                      },
                    },
                  )
                }
              >
                <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{t.label}</div>
                <div className="text-[11px]" style={muted}>{t.hint}</div>
              </button>
            ))}
          </div>
          <button className={button} style={{ ...tall, borderColor: 'var(--border-card)' }} onClick={() => setOpen(false)}>
            Cancel
          </button>
          {create.isError && (
            <p className="text-[11px]" style={{ color: '#B23A35' }}>
              Could not add the page: {(create.error as { message?: string })?.message ?? 'unknown error'}
              {String((create.error as { message?: string })?.message ?? '').includes('chapter_page') ? ' (run the 059 migration first)' : ''}
            </p>
          )}
        </div>
      )}
    </Section>
  )
}

type ChapterFields = Pick<BookItem, 'custom_title' | 'custom_body' | 'chapter_page' | 'pin_side'>

export function ChapterPageFields({
  value,
  view,
  hasPhoto,
  onChange,
}: {
  value: ChapterFields
  /** What the page prints now (its rows), from the laid-out page; null before the book is laid out. */
  view: ChapterPageView | null
  hasPhoto: boolean
  onChange: (fn: (f: ChapterFields) => Partial<ChapterFields>) => void
}) {
  const cp: BookChapterPage = value.chapter_page ?? {}
  const set = (patch: Partial<BookChapterPage>) => onChange((f) => ({ chapter_page: withChapter(f.chapter_page, patch) }))
  const [intro, setIntro] = useState(() => introText(value.custom_body))
  const rows = view?.rows ?? []
  const listOn = cp.list !== 'off'
  const thumbs = typeof cp.thumbs === 'boolean' ? cp.thumbs : rows.length <= THUMBS_AUTO_ROWS
  const geo = view ? chapterGeometry(view, hasPhoto) : null
  const ownSubtitle = cp.subtitle != null
  return (
    <Section title="Chapter page" right={<CustomTag />} name="custom">
      <p className="text-[11px] mb-2" style={muted}>
        Introduces what comes next. It goes on a right-hand page unless you pin it to the left; a blank page keeps the sides right.
      </p>
      <div className="space-y-3">
        <label className="block">
          <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Title</span>
          <input
            spellCheck
            lang="en-US"
            type="text"
            data-panel-field="custom-title"
            value={value.custom_title ?? ''}
            onChange={(e) => onChange(() => ({ custom_title: e.target.value || null }))}
            placeholder="Chapter title"
            maxLength={200}
            className="w-full px-3 rounded-lg border text-sm mt-1"
            style={{ ...fieldStyle, ...tall }}
          />
          <span className="text-[11px]" style={muted}>In the script of the date headings.</span>
        </label>

        <div data-panel-field="chapter-subtitle">
          <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Line under the title</span>
          <div className="flex gap-1.5 mt-1">
            <button className={`${button} flex-1`} style={choice(!ownSubtitle)} onClick={() => set({ subtitle: null })} aria-pressed={!ownSubtitle}>
              Dates that follow
            </button>
            <button className={`${button} flex-1`} style={choice(ownSubtitle)} onClick={() => !ownSubtitle && set({ subtitle: view?.autoSubtitle ?? '' })} aria-pressed={ownSubtitle}>
              My own
            </button>
          </div>
          {ownSubtitle ? (
            <input
              spellCheck
              lang="en-US"
              type="text"
              value={cp.subtitle ?? ''}
              onChange={(e) => set({ subtitle: e.target.value })}
              placeholder="Empty prints no line (for example: Greenport, July 1 to 12)"
              maxLength={200}
              className="w-full px-3 rounded-lg border text-sm mt-1.5"
              style={{ ...fieldStyle, ...tall }}
              data-chapter-subtitle-input
            />
          ) : (
            <p className="text-xs mt-1" style={muted}>{view?.autoSubtitle || 'No dated pages follow yet, so no line prints.'}</p>
          )}
        </div>

        <label className="block" data-panel-field="custom-body">
          <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Intro (optional)</span>
          <textarea
            spellCheck
            lang="en-US"
            value={intro}
            maxLength={INTRO_MAX}
            rows={3}
            onChange={(e) => {
              setIntro(e.target.value)
              const html = introHtml(e.target.value)
              onChange(() => ({ custom_body: html }))
            }}
            placeholder="A few plain lines about this part of the book"
            className="w-full px-3 py-2 rounded-lg border text-sm mt-1"
            style={fieldStyle}
          />
          <span className="text-[11px]" style={muted}>
            {intro.length} of {INTRO_MAX} characters{geo && view?.intro && geo.introLines >= 6 ? '. Longer than 6 lines is cut.' : '.'}
          </span>
        </label>

        <div data-panel-field="chapter-list">
          <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>What's next</span>
          <div className="flex gap-1.5 mt-1" role="radiogroup" aria-label="What's next">
            {[
              { v: 'off', label: 'Off', on: !listOn },
              { v: 'dates', label: 'Dates only', on: listOn && !thumbs },
              { v: 'thumbs', label: 'With photos', on: listOn && thumbs },
            ].map((o) => (
              <button
                key={o.v}
                role="radio"
                aria-checked={o.on}
                className={`${button} flex-1`}
                style={choice(o.on)}
                data-chapter-list-mode={o.v}
                onClick={() => (o.v === 'off' ? set({ list: 'off' }) : set({ list: null, thumbs: o.v === 'thumbs' }))}
              >
                {o.label}
              </button>
            ))}
          </div>
          {listOn && typeof cp.thumbs === 'boolean' && (
            <button className={`${button} mt-1.5`} style={{ ...tall, borderColor: 'var(--border-card)' }} onClick={() => set({ thumbs: null })}>
              Photos automatic (on for {THUMBS_AUTO_ROWS} days or fewer)
            </button>
          )}
          <p className="text-[11px] mt-1" style={muted}>
            {rows.length === 0
              ? 'No pages follow this chapter page yet.'
              : `${rows.length} ${rows.length === 1 ? 'day follows' : 'days follow'} until the next chapter page or the end of the book.${geo && geo.more > 0 && listOn ? ` The page shows ${geo.shown}, then "and ${geo.more} more".` : ''}`}
          </p>
          {listOn && rows.length > 0 && (
            <ul className="mt-2 space-y-1.5" data-chapter-rows>
              {rows.map((r, k) => (
                <li key={r.key} className="flex items-center gap-2" style={{ opacity: geo && k >= geo.shown ? 0.5 : 1 }}>
                  <span className="text-[11px] w-24 flex-shrink-0" style={muted}>{r.date ? rowDate(r.date) : 'No date'}</span>
                  {r.date ? (
                    <input
                      spellCheck
                      lang="en-US"
                      type="text"
                      value={r.label}
                      maxLength={LABEL_MAX}
                      onChange={(e) => {
                        const date = r.date!
                        onChange((f) => ({ chapter_page: withLabel(f.chapter_page, date, e.target.value, r.defaultLabel) }))
                      }}
                      placeholder={r.defaultLabel || 'Label (optional)'}
                      className="flex-1 min-w-0 px-2 rounded-lg border text-sm"
                      style={{ ...fieldStyle, ...tall }}
                      aria-label={`Label for ${rowDate(r.date)}`}
                      data-chapter-row-label={r.date}
                    />
                  ) : (
                    <span className="flex-1 text-sm" style={{ color: 'var(--text-primary)' }}>{r.label}</span>
                  )}
                  {r.own && r.date && (
                    <button
                      className={button}
                      style={{ ...tall, borderColor: 'var(--border-card)' }}
                      onClick={() => {
                        const date = r.date!
                        onChange((f) => ({ chapter_page: withLabel(f.chapter_page, date, null, r.defaultLabel) }))
                      }}
                    >
                      Reset
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div data-panel-field="chapter-side">
          <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Side of the spread</span>
          <div className="flex gap-1.5 mt-1">
            {[
              { v: null, label: 'Right (default)' },
              { v: 'left' as const, label: 'Left' },
            ].map((o) => (
              <button
                key={o.label}
                className={`${button} flex-1`}
                style={choice((value.pin_side ?? null) === o.v || (o.v === null && value.pin_side === 'right'))}
                onClick={() => onChange(() => ({ pin_side: o.v }))}
                data-chapter-side={o.v ?? 'right'}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Section>
  )
}

/** For an older chapter divider: make it a chapter page (subtitle, intro, What's next). */
export function MakeChapterPage({ onMake }: { onMake: () => void }) {
  return (
    <Section title="Chapter page" name="chapter-upgrade">
      <p className="text-[11px] mb-2" style={muted}>
        Add a line under the title, a short intro and a list of what comes next. The page keeps its title and photo.
      </p>
      <button className={button} style={{ ...tall, borderColor: 'var(--border-card)', color: 'var(--accent)' }} onClick={onMake} data-make-chapter-page>
        Make it a chapter page
      </button>
    </Section>
  )
}
