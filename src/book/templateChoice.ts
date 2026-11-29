import type { LayoutId } from './catalog'

/**
 * Automatic photo templates by shape (with "Use the new templates
 * automatically", 052). For a page of photos with no words, every template
 * that holds its photo count is scored by how much of each photo its slot
 * cuts off where it prints (Edge safety, a caption line under the photo,
 * the photo's zoom), with the photo centered on its faces when it has them.
 * The photos keep their order: photo 1 goes in slot 1 and so on.
 *
 * Best first:
 * 1. no photo loses more than AUTO_CROP_LIMIT;
 * 2. fewer photos whose faces the crop cuts into (only photos with faces,
 *    when "Center crops on faces" is on);
 * 3. the least cropped worst photo, in whole percent;
 * 4. the least cropped photos on average, in whole percent;
 * 5. the order by orientation the templates had before (catalog
 *    templatesFor()), so equal scores keep the earlier choice.
 *
 * The choice reads only the page's own photos, never the page before it,
 * so a page whose photos do not change keeps its layout when other pages
 * change. When every template crops a photo by more than the limit, the
 * best one is used and the page carries the crop flag at that limit.
 *
 * "Arrange photos to fit" (053, bestArrangement()): the photos may also
 * change slots on the page. Every order of every template is scored the
 * same way, with fewer photos moved from their stored place as the last
 * tie-break before the template order. The arranged order is used only
 * when it does clearly better than the best template in the stored order:
 * it keeps every photo under the limit where the stored order cannot, it
 * cuts into fewer faces, or its worst photo loses at least ARRANGE_GAIN
 * less. Nothing is stored: the order is worked out at layout time from the
 * page's own photos, so a page whose photos do not change keeps it.
 */

/** A photo losing more than this share of its area to the crop is avoided when another template does better. */
export const AUTO_CROP_LIMIT = 0.35

/** How one photo prints in one slot. */
export interface SlotScore {
  /** Share of the photo's area cut off, 0 to 1. */
  lost: number
  /** The photo has faces and the crop cuts into the box around them. */
  facesCut: boolean
}

export interface TemplateScore {
  layout: LayoutId
  /** The worst photo's loss, 0 to 1. */
  worst: number
  mean: number
  facesCut: number
  over: boolean
}

export function scoreTemplate(layout: LayoutId, slots: SlotScore[]): TemplateScore {
  const worst = slots.reduce((m, s) => Math.max(m, s.lost), 0)
  const mean = slots.length ? slots.reduce((n, s) => n + s.lost, 0) / slots.length : 0
  return {
    layout,
    worst,
    mean,
    facesCut: slots.filter((s) => s.facesCut).length,
    // A hair over the limit from rounding is not over it.
    over: worst > AUTO_CROP_LIMIT + 0.0005,
  }
}

const pct = (v: number) => Math.round(v * 100)

/** The candidates, best first (`order`: the templates for the count in their old order, which breaks ties). */
export function rankByCrop(order: LayoutId[], score: (layout: LayoutId) => SlotScore[]): TemplateScore[] {
  const scored = order.map((l) => scoreTemplate(l, score(l)))
  const at = new Map(order.map((l, i) => [l, i]))
  return scored.sort(
    (a, b) =>
      Number(a.over) - Number(b.over) ||
      a.facesCut - b.facesCut ||
      pct(a.worst) - pct(b.worst) ||
      pct(a.mean) - pct(b.mean) ||
      (at.get(a.layout) ?? 0) - (at.get(b.layout) ?? 0),
  )
}

/** The template a page of these photos gets. */
export function bestTemplate(order: LayoutId[], score: (layout: LayoutId) => SlotScore[]): LayoutId {
  return rankByCrop(order, score)[0]?.layout ?? order[0]
}

/** Where a page's photos go: `order[j]` is the photo (its place in the stored order) printed in slot j; null: the stored order. */
export interface Arrangement {
  layout: LayoutId
  order: number[] | null
}

/** Photos change slots only when the worst photo then loses at least this much less (or see bestArrangement()). */
export const ARRANGE_GAIN = 0.05

/** Every order of 0 .. n-1 (n is 6 at most: 720 orders). */
function orders(n: number): number[][] {
  if (n <= 1) return [Array.from({ length: n }, (_, i) => i)]
  const out: number[][] = []
  const walk = (left: number[], acc: number[]) => {
    if (left.length === 0) {
      out.push(acc)
      return
    }
    for (let k = 0; k < left.length; k++) walk([...left.slice(0, k), ...left.slice(k + 1)], [...acc, left[k]])
  }
  walk(Array.from({ length: n }, (_, i) => i), [])
  return out
}

interface Scored extends TemplateScore {
  order: number[]
  moved: number
  at: number
}

const better = (a: Scored, b: Scored) =>
  Number(a.over) - Number(b.over) ||
  a.facesCut - b.facesCut ||
  pct(a.worst) - pct(b.worst) ||
  pct(a.mean) - pct(b.mean) ||
  a.moved - b.moved ||
  a.at - b.at

/**
 * The template and the order for a page of `n` photos (`templates`: the
 * templates for the count in their old order; `cell(layout, photo, slot)`:
 * how photo `photo` prints in slot `slot`). See the comment at the top.
 */
export function bestArrangement(templates: LayoutId[], n: number, cell: (layout: LayoutId, photo: number, slot: number) => SlotScore): Arrangement {
  const all = orders(n)
  const identity = all[0]
  let inOrder: Scored | null = null
  let arranged: Scored | null = null
  templates.forEach((layout, at) => {
    const m = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => cell(layout, i, j)))
    for (const order of all) {
      const s: Scored = { ...scoreTemplate(layout, order.map((i, j) => m[i][j])), order, moved: order.filter((i, j) => i !== j).length, at }
      if (order === identity && (!inOrder || better(s, inOrder) < 0)) inOrder = s
      if (!arranged || better(s, arranged) < 0) arranged = s
    }
  })
  const a = arranged as Scored | null
  const o = inOrder as Scored | null
  if (!a || !o) return { layout: templates[0], order: null }
  const clearly = (a.over ? 0 : 1) > (o.over ? 0 : 1) || a.facesCut < o.facesCut || pct(o.worst) - pct(a.worst) >= pct(ARRANGE_GAIN)
  if (a.moved > 0 && clearly) return { layout: a.layout, order: a.order }
  return { layout: o.layout, order: null }
}

/** Whether the face box (fractions of the photo) shows whole inside the visible part of the photo. */
export function facesShow(face: { x: number; y: number; w: number; h: number }, visible: { x: number; y: number; w: number; h: number }): boolean {
  const e = 0.005
  return face.x >= visible.x - e && face.y >= visible.y - e && face.x + face.w <= visible.x + visible.w + e && face.y + face.h <= visible.y + visible.h + e
}
