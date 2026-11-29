import { useState, type ReactNode } from 'react'
import { LAYOUTS, type LayoutId } from '../catalog'
import type { CoverData } from '../layouts'
import type { BookPage } from '../paginate'
import { clearPaused, pageInSeg, reusePaused, type PageLayoutState } from '../pageLayouts'
import { ScaledPage } from '../ScaledPage'
import type { BookPageLayout } from '../../types'
import { Banner, Section, smallButton } from './parts'

/**
 * Per-page layouts in the preview panel (043): the picker for a photo page
 * after the item's first, and the banner for picks paused because the
 * item's page count changed. Both only call back with a new page_layouts
 * list; the panel saves it through the draft (book_items only).
 */

const pageList = (nums: number[]) =>
  nums.length === 1 ? `page ${nums[0]}` : `pages ${nums.slice(0, -1).join(', ')} and ${nums[nums.length - 1]}`

/** What a page holds, in a few words, for the banner. */
function describe(page: BookPage | undefined): string {
  if (!page) return 'nothing (the entry has fewer pages now)'
  if (page.photos.length && !page.blocks.length) return `a photo page with ${page.photos.length} photo${page.photos.length === 1 ? '' : 's'}`
  if (page.blocks.length && !page.photos.length) return 'text'
  return `text and ${page.photos.length} photo${page.photos.length === 1 ? '' : 's'}`
}

/** Layouts for one photo page after the first; `auto` is the page as it prints without a pick. */
export function PageLayoutPicker({
  page,
  auto,
  index,
  count,
  note = '',
  part,
  cover,
  value,
  onChange,
  fits,
  children,
  templates,
  gallery,
}: {
  page: BookPage
  auto: BookPage | null
  index: number
  count: number
  /** Added to the title: the part's left-out pages (050), "(page 2 left out)". */
  note?: string
  /** The segment's number (044) when the entry has page breaks. */
  part?: number
  cover: CoverData
  value: string | null
  onChange: (id: LayoutId | null) => void
  /** Layouts with a slot for every photo on the page (src/book/layoutChoice.ts layoutGroups()). */
  fits: LayoutId[]
  /** The rows for layouts with fewer or more slots (LayoutMismatch). */
  children?: ReactNode
  /** The All templates button, or the note when the page has no photo. */
  templates?: ReactNode
  /** The All templates gallery: shown in place of the Fits row and the note under it. */
  gallery?: ReactNode
}) {
  const tiles: { id: LayoutId | null; page: BookPage | null }[] = [
    { id: null, page: auto },
    ...fits.map((id) => ({ id, page: { ...page, layout: id } })),
  ]
  return (
    <Section name="layout" title={`Layout: page ${index + 1} of ${count} in ${part !== undefined ? `part ${part + 1} of this entry` : 'this entry'}${note}`}>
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
          <div className="flex gap-3 overflow-x-auto pb-1" data-page-layouts>
            {tiles.map(({ id, page: p }) => {
              const active = id === value
              const label = id ? LAYOUTS[id].label : `Auto${p ? ` (${LAYOUTS[p.layout].label})` : ''}`
              return (
                <button key={id ?? 'auto'} onClick={() => onChange(id)} className="flex flex-col items-center gap-1 cursor-pointer flex-shrink-0" style={{ width: 120 }}>
                  <div className="rounded" style={{ outline: active ? '2px solid var(--accent)' : 'none', outlineOffset: 3 }}>
                    {p ? <ScaledPage page={p} cover={cover} size={120} /> : <div style={{ width: 120, height: 120 }} />}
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
            This layout is for this page only. Tap a photo on another page of this entry to choose that page's layout. If the entry's page count changes
            later, this choice is paused until you check it.
          </p>
        </>
      )}
    </Section>
  )
}

/**
 * Picks paused because the page count changed (or the page at that number
 * no longer takes the layout). "Use them on the same page numbers" first
 * shows the pages as they would print, then applies.
 */
export function PausedLayoutsBanner({
  state,
  list,
  pages,
  cover,
  onApply,
}: {
  state: PageLayoutState
  list: BookPageLayout[]
  pages: BookPage[]
  cover: CoverData
  onApply: (next: BookPageLayout[]) => void
}) {
  const [preview, setPreview] = useState(false)
  const reuse = reusePaused(list, state, pages)
  const segmented = Object.keys(state.counts).length > 1 || state.paused.some((pl) => pl.seg > 0)
  // One sentence per segment (044): what it had, which pages, what it has now.
  const bySeg = [...new Set(state.paused.map((pl) => pl.seg))].sort((a, b) => a - b).map((seg) => {
    const mine = state.paused.filter((pl) => pl.seg === seg)
    const had = [...new Set(mine.map((pl) => pl.of))]
    const nums = mine.map((pl) => pl.page + 1).sort((a, b) => a - b)
    const now = state.counts[seg]
    const where = segmented ? `Part ${seg + 1} of this entry` : 'This entry'
    return now === undefined
      ? `${where} is no longer a separate part (its page break was lost or removed), so the layouts for its ${pageList(nums)} are paused.`
      : `${where} had ${had.join(' or ')} page${had.length === 1 && had[0] === 1 ? '' : 's'} when you picked layouts for ${pageList(nums)}; it now has ${now}.`
  })
  const pageAt = (pl: BookPageLayout) => pageInSeg(pages, pl.seg, pl.page)
  return (
    <Banner>
      <div className="w-full space-y-2" data-paused-layouts>
        <p>
          <strong>Page layouts paused.</strong> {bySeg.join(' ')} Those layouts are not printed, so they never land on the wrong page.
        </p>
        {!preview ? (
          <div className="flex flex-wrap gap-2">
            <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => setPreview(true)}>
              Use them on the same page numbers
            </button>
            <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => onApply(clearPaused(list, state))}>
              Clear them
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <p>
              Each layout goes on whatever is now on its page number, which may not be the page you picked it for:
            </p>
            <ul className="list-disc pl-4 space-y-0.5">
              {state.paused
                .slice()
                .sort((a, b) => a.page - b.page)
                .map((pl) => {
                  const kept = reuse.kept.includes(pl)
                  return (
                    <li key={`${pl.seg}:${pl.page}:${pl.layout}`}>
                      {segmented ? `Part ${pl.seg + 1}, page` : 'Page'} {pl.page + 1} now holds {describe(pageAt(pl))}.{' '}
                      {kept ? `It will print as ${LAYOUTS[pl.layout as LayoutId]?.label ?? pl.layout}.` : `${LAYOUTS[pl.layout as LayoutId]?.label ?? pl.layout} does not fit it, so that layout is cleared.`}
                    </li>
                  )
                })}
            </ul>
            {reuse.kept.length > 0 && (
              <div className="flex gap-3 overflow-x-auto pb-1" data-reuse-preview>
                {reuse.kept.map((pl) => (
                  <div key={`${pl.seg}:${pl.page}`} className="flex flex-col items-center gap-1 flex-shrink-0" style={{ width: 120 }}>
                    <ScaledPage page={{ ...pageAt(pl)!, layout: pl.layout as LayoutId }} cover={cover} size={120} />
                    <span className="text-[11px]">{segmented ? `Part ${pl.seg + 1}, page` : 'Page'} {pl.page + 1}, after</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                className={smallButton}
                style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                onClick={() => {
                  setPreview(false)
                  onApply(reuse.list)
                }}
              >
                {reuse.kept.length ? 'Apply' : 'Clear them'}
              </button>
              <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => setPreview(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </Banner>
  )
}
