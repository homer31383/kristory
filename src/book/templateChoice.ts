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

/** Whether the face box (fractions of the photo) shows whole inside the visible part of the photo. */
export function facesShow(face: { x: number; y: number; w: number; h: number }, visible: { x: number; y: number; w: number; h: number }): boolean {
  const e = 0.005
  return face.x >= visible.x - e && face.y >= visible.y - e && face.x + face.w <= visible.x + visible.w + e && face.y + face.h <= visible.y + visible.h + e
}
