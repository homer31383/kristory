import { lockState } from './lock'
import { canColor, colorLabel, designColor, ownPages, withPageColor, type PageColor } from './pageColor'
import type { PageLayoutState } from './pageLayouts'
import type { BookPage, Pagination } from './paginate'
import type { BookItem, BookPageColor } from '../types'

/**
 * "Mix up the colors" (056): suggests page colors so that no more than `n`
 * white pages print in a row. It reads the printed pages in order; a page it
 * may color is an item's page (canColor()) with no color picked by hand and
 * no layout picked by hand (lockState(): layout_override, a part's first
 * page pick or a later page's pick). Its own earlier suggestions (`mix`) are
 * set aside first, so running it again starts from the book as designed.
 * Every other page (the title page, a dedication, blanks, trip openers,
 * pages picked by hand) counts in a run as the color it prints in.
 *
 * In a run that grows past `n`, the latest page it may color turns to a
 * color, and the count starts again after it; a run with no such page is
 * reported (`stuck`). Colors take turns (Pale blue-gray, Navy, Mid blue),
 * skipping one that the page before or after it already prints in.
 *
 * planMix() only plans: the changes in words (`changes`) and, per item, the
 * page_colors to write (`writes`). Nothing is written until Accept.
 */

export const MIX_DEFAULT = 4
export const MIX_TURNS: PageColor[] = ['pale', 'navy', 'mid']

export interface MixChange {
  page: number
  itemId: string
  from: PageColor
  to: PageColor
}

export interface MixPlan {
  changes: MixChange[]
  /** Per item, its page_colors before and after. */
  writes: { itemId: string; before: BookPageColor[]; after: BookPageColor[] }[]
  /** White runs longer than n that no page could break: first and last page numbers. */
  stuck: { from: number; to: number }[]
}

export function clampRun(n: number): number {
  return Math.max(1, Math.min(20, Math.round(Number(n) || MIX_DEFAULT)))
}

/** A page Mix up the colors may color: an item's page whose color and layout were not picked by hand. */
export function mixable(page: BookPage, item: BookItem | undefined, state: PageLayoutState | undefined): boolean {
  if (!item || page.leftOut || !canColor(page)) return false
  if (page.color && !page.colorMix) return false
  if (page.itemIds.length === 1 && !page.quiet) {
    const lock = lockState(page, item, state)
    if (lock.can && lock.locked) return false
  }
  return true
}

export function planMix(pagination: Pick<Pagination, 'pages' | 'allByItem' | 'layoutsByItem'>, items: BookItem[], n: number): MixPlan {
  const run = clampRun(n)
  const byId = new Map(items.map((i) => [i.id, i]))
  const pages = pagination.pages
  const can = pages.map((p) => mixable(p, byId.get(p.itemIds[0]), pagination.layoutsByItem.get(p.itemIds[0])))
  // The book without the earlier suggestions: hand colors stay, every page that may change is as designed.
  const next: PageColor[] = pages.map((p, i) => (can[i] ? designColor(p.layout) : p.color ?? designColor(p.layout)))
  const stuck: MixPlan['stuck'] = []
  let turn = 0
  let start = 0
  let count = 0
  for (let i = 0; i < pages.length; i++) {
    if (next[i] !== 'white') {
      count = 0
      continue
    }
    if (count === 0) start = i
    count++
    if (count <= run) continue
    let j = i
    while (j >= start && !can[j]) j--
    if (j < start) {
      const last = stuck[stuck.length - 1]
      if (last && last.from === pages[start].number) last.to = pages[i].number
      else stuck.push({ from: pages[start].number, to: pages[i].number })
      continue
    }
    const around = [next[j - 1], next[j + 1]]
    let pick = MIX_TURNS[turn % MIX_TURNS.length]
    for (let k = 0; k < MIX_TURNS.length; k++) {
      const c = MIX_TURNS[(turn + k) % MIX_TURNS.length]
      if (!around.includes(c)) {
        pick = c
        turn = turn + k + 1
        break
      }
    }
    next[j] = pick
    start = j + 1
    count = i - j
  }

  const changes: MixChange[] = []
  const lists = new Map<string, BookPageColor[]>()
  const listOf = (id: string) => {
    if (!lists.has(id)) lists.set(id, (byId.get(id)?.page_colors ?? []).filter((r) => !r.mix))
    return lists.get(id)!
  }
  // Every item that had suggestions starts over from its hand picks.
  for (const i of items) if ((i.page_colors ?? []).some((r) => r.mix)) listOf(i.id)
  pages.forEach((p, i) => {
    if (!can[i]) return
    const id = p.itemIds[0]
    const now = p.color ?? designColor(p.layout)
    if (next[i] !== now) changes.push({ page: p.number, itemId: id, from: now, to: next[i] })
    if (next[i] !== designColor(p.layout)) {
      const own = ownPages(pagination.allByItem.get(id) ?? [], id)
      const target = own.find((q) => !q.leftOut && q.number === p.number)
      if (target) lists.set(id, withPageColor(listOf(id), target, own, next[i], true))
    }
  })
  const writes: MixPlan['writes'] = []
  for (const [itemId, after] of lists) {
    const before = byId.get(itemId)?.page_colors ?? []
    if (JSON.stringify(before) !== JSON.stringify(after)) writes.push({ itemId, before, after })
  }
  return { changes, writes, stuck }
}

/** A change in words: "White to Pale blue-gray". */
export function changeWords(c: MixChange): string {
  return `${colorLabel(c.from)} to ${colorLabel(c.to)}`
}

export interface ColorWrite {
  itemId: string
  before: BookPageColor[]
  after: BookPageColor[]
}

/**
 * Review's Select pages, "Page color, every page": one color (null: as
 * designed) on every page of the selected items that can take one, left-out
 * pages aside. A page several days share keeps its pick on the item it
 * starts with (written there). `pages` is the number of pages set.
 */
export function planColorAll(
  selected: { itemId: string; pages: BookPage[] }[],
  allByItem: Map<string, BookPage[]>,
  items: BookItem[],
  color: PageColor | null,
): { writes: ColorWrite[]; pages: number } {
  const byId = new Map(items.map((i) => [i.id, i]))
  const lists = new Map<string, BookPageColor[]>()
  const seen = new Set<number>()
  let pages = 0
  for (const s of selected) {
    for (const p of s.pages) {
      if (p.leftOut || !canColor(p) || seen.has(p.number)) continue
      seen.add(p.number)
      const owner = p.itemIds[0]
      const own = ownPages(allByItem.get(owner) ?? [], owner)
      const target = own.find((q) => !q.leftOut && q.number === p.number)
      if (!target) continue
      const list = lists.get(owner) ?? byId.get(owner)?.page_colors ?? []
      lists.set(owner, withPageColor(list, target, own, color))
      pages++
    }
  }
  const writes: ColorWrite[] = []
  for (const [itemId, after] of lists) {
    const before = byId.get(itemId)?.page_colors ?? []
    if (JSON.stringify(before) !== JSON.stringify(after)) writes.push({ itemId, before, after })
  }
  return { writes, pages }
}
