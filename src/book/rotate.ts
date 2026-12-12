import type { BookPhotoSlot } from '../types'
import type { BookPhoto } from './model'
import type { FaceBox } from './faceCrop'

/**
 * Rotate a photo inside its frame (no migration: two keys on the photo's slot
 * in book_items.photo_ids, next to its crop). `rotate` turns it clockwise in
 * quarter turns (90, 180, 270; 0 left out) and `straighten` tilts it from -15
 * to +15 degrees (0 left out). The journal photo and its files never change.
 *
 * Every reader sees the photo as it is turned: buildItemView() gives each
 * placed photo a turned copy (turnedPhoto()): width and height swapped for a
 * quarter turn, faces turned with it, and `turn` saying how to draw it. So the
 * layout choice and the photo templates by shape, Arrange photos to fit, the
 * 1.5 in minimum, crops, DPI and face crops all work on the turned photo, and
 * the renderers (TurnedImage) draw the file turned. A photo with no turn is
 * the same object as before, so its pages render byte for byte as before.
 */

export type QuarterTurn = 0 | 90 | 180 | 270

export interface PhotoTurn {
  rotate: QuarterTurn
  /** Degrees, -15 to +15, clockwise positive. */
  straighten: number
}

export const STRAIGHTEN_MAX = 15
export const STRAIGHTEN_STEP = 0.5

export function quarterOf(v: unknown): QuarterTurn {
  const n = typeof v === 'number' && Number.isFinite(v) ? ((Math.round(v / 90) * 90) % 360 + 360) % 360 : 0
  return n as QuarterTurn
}

export function straightenOf(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0
  const s = Math.round(v / STRAIGHTEN_STEP) * STRAIGHTEN_STEP
  return Math.max(-STRAIGHTEN_MAX, Math.min(STRAIGHTEN_MAX, s)) || 0
}

/** The slot's turn; null when it has none. */
export function turnOf(slot: Pick<BookPhotoSlot, 'rotate' | 'straighten'> | null | undefined): PhotoTurn | null {
  if (!slot) return null
  const rotate = quarterOf(slot.rotate)
  const straighten = straightenOf(slot.straighten)
  return rotate || straighten ? { rotate, straighten } : null
}

/** A face box turned with its photo (fractions of the photo, clockwise quarter turns). */
export function turnFace(f: FaceBox, rotate: QuarterTurn): FaceBox {
  if (rotate === 90) return { x: 1 - f.y - f.h, y: f.x, w: f.h, h: f.w }
  if (rotate === 180) return { x: 1 - f.x - f.w, y: 1 - f.y - f.h, w: f.w, h: f.h }
  if (rotate === 270) return { x: f.y, y: 1 - f.x - f.w, w: f.h, h: f.w }
  return f
}

/**
 * The photo as its slot turns it: for a quarter turn its sizes are swapped
 * (print copy too) and its faces turned; `turn` tells the renderers how to
 * draw the file. No turn: the same object.
 */
export function turnedPhoto<T extends BookPhoto>(photo: T, slot: Pick<BookPhotoSlot, 'rotate' | 'straighten'> | null | undefined): T {
  const turn = turnOf(slot)
  if (!turn) return photo
  const quarter = turn.rotate === 90 || turn.rotate === 270
  return {
    ...photo,
    ...(quarter
      ? { width: photo.height, height: photo.width, print_width: photo.print_height, print_height: photo.print_width }
      : {}),
    ...(photo.face ? { face: turnFace(photo.face, turn.rotate) } : {}),
    turn,
  }
}

/** The next clockwise quarter turn. */
export const nextQuarter = (r: QuarterTurn): QuarterTurn => (((r + 90) % 360) as QuarterTurn)

/**
 * How much a tilted photo is scaled up so it still covers its frame with no
 * empty corners: the box it fills (in the frame's px, `box`) is turned by
 * `deg` about its center and grown until every corner of the frame is inside.
 */
export function coverScale(frame: { w: number; h: number }, box: { x: number; y: number; w: number; h: number }, deg: number): number {
  if (!deg || box.w <= 0 || box.h <= 0) return 1
  const t = (deg * Math.PI) / 180
  const cos = Math.cos(t)
  const sin = Math.sin(t)
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  let s = 1
  for (const [px, py] of [
    [0, 0],
    [frame.w, 0],
    [0, frame.h],
    [frame.w, frame.h],
  ]) {
    const dx = px - cx
    const dy = py - cy
    const lx = dx * cos + dy * sin
    const ly = -dx * sin + dy * cos
    s = Math.max(s, (2 * Math.abs(lx)) / box.w, (2 * Math.abs(ly)) / box.h)
  }
  return s
}

/**
 * Where the file's own (unturned) image element goes so that, turned, it
 * fills `box` (the turned photo's box in its frame, from photoBox()): its size,
 * its left and top in the frame, and the CSS transform. `cover`: scale up for
 * a tilt so the frame has no empty corners (a photo that fills its frame); on
 * a mat (zoomed out) it turns in place.
 */
export function turnedElement(
  frame: { w: number; h: number },
  box: { x: number; y: number; w: number; h: number },
  turn: PhotoTurn,
  cover: boolean,
): { left: number; top: number; width: number; height: number; transform: string; scale: number } {
  const quarter = turn.rotate === 90 || turn.rotate === 270
  const width = quarter ? box.h : box.w
  const height = quarter ? box.w : box.h
  const scale = cover ? coverScale(frame, box, turn.straighten) : 1
  const angle = turn.rotate + turn.straighten
  const r = (n: number) => Math.round(n * 1000) / 1000
  return {
    left: r(box.x + box.w / 2 - width / 2),
    top: r(box.y + box.h / 2 - height / 2),
    width: r(width),
    height: r(height),
    transform: `rotate(${r(angle)}deg)${scale > 1 ? ` scale(${r(scale)})` : ''}`,
    scale,
  }
}


/**
 * The slot turned one more quarter clockwise. A focal point set by hand is
 * turned with the photo (it stays on the same part of the picture); on a
 * photo with faces (052) it is cleared instead, so the crop centres on the
 * faces again for the new shape.
 */
export function turnSlot(slot: BookPhotoSlot, hasFaces: boolean): BookPhotoSlot {
  const rotate = nextQuarter(quarterOf(slot.rotate))
  const { rotate: _r, focal_x, focal_y, ...rest } = slot
  void _r
  const out: BookPhotoSlot = { ...rest, ...(rotate ? { rotate } : {}) }
  if (hasFaces || (focal_x == null && focal_y == null)) return out
  // A point (x, y) of the photo is at (1 - y, x) after a clockwise quarter turn.
  const r = (n: number) => Math.round(n * 1000) / 1000
  return { ...out, focal_x: r(1 - (focal_y ?? 0.5)), focal_y: r(focal_x ?? 0.5) }
}

/** The slot with its tilt set (0 removes the key). */
export function straightenSlot(slot: BookPhotoSlot, deg: number): BookPhotoSlot {
  const v = straightenOf(deg)
  const { straighten: _s, ...rest } = slot
  void _s
  return v ? { ...rest, straighten: v } : rest
}

/**
 * The style for a small square thumbnail (object-fit: cover) of a turned
 * photo: turned in place and, for a tilt, scaled so no corner shows. Nothing
 * for a photo with no turn, so plain thumbnails stay as they were.
 */
export function thumbTurnStyle(turn: { rotate: number; straighten: number } | undefined | null): { transform?: string } {
  if (!turn || (!turn.rotate && !turn.straighten)) return {}
  const s = coverScale({ w: 1, h: 1 }, { x: 0, y: 0, w: 1, h: 1 }, turn.straighten)
  const r = (n: number) => Math.round(n * 1000) / 1000
  return { transform: `rotate(${r(turn.rotate + turn.straighten)}deg)${s > 1 ? ` scale(${r(s)})` : ''}` }
}
