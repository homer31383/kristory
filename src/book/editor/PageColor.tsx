import type { BookPage } from '../paginate'
import type { BookPageColor } from '../../types'
import type { CoverData } from '../layouts/cover'
import { ScaledPage } from '../ScaledPage'
import { PAGE_COLORS, canColor, colorLabel, designColor, ownPages, pickOn, swatchOf, withPageColor, type PageColor } from '../pageColor'
import { THEMES, DEFAULT_THEME } from '../tokens'
import { Section } from './parts'
import { undoFields, type PanelUndo } from './panelUndo'
import type { ItemDraft } from './useItemDraft'

const THUMB = 52
const PALETTE = THEMES[DEFAULT_THEME].color

/**
 * Page color (056, src/book/pageColor.ts): each page of the item that
 * prints, with its color and a button per color (White, Pale blue-gray, Mid
 * blue, Navy) and As designed (its layout's own color). A pick saves with the
 * draft (an 8 second Undo outside the panel; Revert page edits covers it). A
 * page shared by days (a quiet pair, combined days) keeps its pick on the
 * item it starts with, written at once there (writeOther). A color never
 * changes what prints where.
 */
export function PageColorSection({
  itemId,
  draft,
  pages,
  allByItem,
  listOf,
  nameOf,
  cover,
  onScreen,
  onShowPage,
  onUndoable,
}: {
  itemId: string
  draft: ItemDraft
  /** The item's pages in order, printed and left out. */
  pages: BookPage[]
  /** Every item's pages (Pagination.allByItem), for a shared page's first item. */
  allByItem: Map<string, BookPage[]> | null
  /** Another item's saved picks. */
  listOf: (id: string) => BookPageColor[]
  /** An item's name ("Jul 2", a custom page's title). */
  nameOf: (id: string) => string
  cover: CoverData
  onScreen: number[]
  onShowPage?: (pageNo: number) => void
  onUndoable: (undo: PanelUndo) => void
}) {
  const current = draft.current
  const shown = pages.filter((p) => !p.leftOut && canColor(p))
  if (!current || shown.length === 0) return null

  const rowFor = (p: BookPage) => {
    const owner = p.itemIds[0]
    const mine = owner === itemId
    const own = mine ? ownPages(pages, itemId) : ownPages(allByItem?.get(owner) ?? [], owner)
    const target = mine ? p : own.find((q) => !q.leftOut && q.number === p.number) ?? null
    const list = mine ? current.page_colors ?? [] : listOf(owner)
    const pick = target ? pickOn(list, target, own) : null
    return { owner, mine, own, target, list, pick }
  }

  const set = (p: BookPage, color: PageColor | null) => {
    const { owner, mine, own, target, list } = rowFor(p)
    if (!target) return
    const next = withPageColor(list, target, own, color)
    const message = color ? `Page ${p.number}: ${colorLabel(color)}.` : `Page ${p.number}: as designed.`
    if (mine) draft.edit((f) => ({ ...f, page_colors: next }))
    else void draft.writeOther([owner], { page_colors: next })
    onUndoable(undoFields(owner, { page_colors: list }, message))
  }

  return (
    <Section title={shown.length > 1 ? `Page color: ${shown.length} pages` : 'Page color'} name="color">
      <ul className="space-y-3">
        {shown.map((p) => {
          const { mine, owner, pick } = rowFor(p)
          const designed = designColor(p.layout)
          const prints = p.color ?? designed
          const why = pick ? (pick.mix ? 'suggested by Mix up the colors' : 'picked by hand') : "its layout's color"
          const on = onScreen.includes(p.number)
          return (
            <li key={`${p.number}`} data-page-color-row={p.number}>
              <div className="flex items-center gap-2 mb-1.5">
                <button
                  type="button"
                  onClick={() => onShowPage?.(p.number)}
                  className="flex-shrink-0 rounded cursor-pointer"
                  style={{ width: THUMB, height: THUMB, minHeight: 44, outline: on ? '2px solid var(--accent)' : '1px solid var(--border-card)' }}
                  aria-label={`Show page ${p.number}`}
                >
                  <ScaledPage page={p} cover={cover} size={THUMB} />
                </button>
                <div className="min-w-0 flex-1 text-xs" style={{ color: 'var(--text-primary)' }}>
                  <div className="font-medium">Page {p.number}</div>
                  <div style={{ color: 'var(--text-secondary)' }} data-page-color-now={prints}>
                    {colorLabel(prints)}, {why}.
                  </div>
                  {!mine && (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Shared with {nameOf(owner)}: its color is kept there.
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Color of page ${p.number}`}>
                <button
                  type="button"
                  onClick={() => set(p, null)}
                  disabled={!pick}
                  className="px-2.5 rounded-lg border text-xs cursor-pointer disabled:opacity-40 disabled:cursor-default"
                  style={{ minHeight: 44, minWidth: 44, borderColor: !pick ? 'var(--accent)' : 'var(--border-card)', color: 'var(--text-primary)' }}
                  aria-pressed={!pick}
                  data-page-color-auto
                  title={`As designed: ${colorLabel(designed)}`}
                >
                  As designed
                </button>
                {PAGE_COLORS.map((c) => {
                  const chosen = !!pick && pick.color === c.value
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => set(p, c.value)}
                      className="rounded-lg border cursor-pointer flex items-center justify-center"
                      style={{
                        width: 44,
                        height: 44,
                        background: swatchOf(c.value),
                        borderColor: chosen ? 'var(--accent)' : 'var(--border-card)',
                        boxShadow: chosen ? '0 0 0 2px var(--accent)' : undefined,
                      }}
                      aria-label={c.label}
                      aria-pressed={chosen}
                      title={c.label}
                      data-page-color={c.value}
                    >
                      {chosen && (
                        <span aria-hidden="true" style={{ color: c.value === 'white' || c.value === 'pale' ? PALETTE.ink : PALETTE.cream, fontSize: 16, fontWeight: 700 }}>
                          ✓
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </li>
          )
        })}
      </ul>
      <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
        The page's text, rules, badges, sprigs and page number change with it; photos stay as they are. Mix up the colors (in Book check) can change pages left as designed, never a color picked here.
      </p>
    </Section>
  )
}
