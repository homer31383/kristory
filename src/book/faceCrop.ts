import { photoScale, type CropValue, type Size } from './crop'
import { bookPhotoKey, photoPixels, type BookPhoto } from './model'
import type { BookItem, BookPhotoRow } from '../types'

/**
 * Crops centered on faces (book_books.face_crops, 052). The on-device
 * detector (faceDetect.ts) finds faces once per photo and book_photo_faces
 * keeps them. A photo whose slot has no focal point set by hand (neither
 * focal_x nor focal_y on its slot in photo_ids) then gets a default focal
 * point worked out for the shape it prints in: the faces' box is kept in
 * view and centered where the crop allows, with a little room above the
 * heads. Nothing is stored: the default follows the slot (another layout,
 * photo sizes, a zoom) and goes when the setting is off. Dragging the photo
 * or its focal point stores a focal point as before; Reset goes back to
 * the default.
 */

/** A face as the detector found it, as fractions of the photo (0 to 1). */
export interface FoundFace {
  x: number
  y: number
  w: number
  h: number
  score: number
}

/** The box around the faces that count, as fractions of the photo. */
export interface FaceBox {
  x: number
  y: number
  w: number
  h: number
}

/** Faces below this score do not count. */
export const FACE_SCORE = 0.5
/** A face smaller than this share of the largest face's area is in the background and does not count. */
const BACKGROUND_AREA = 0.12
/** Room kept above the faces, as a share of the box's height (hair, the top of a head). */
const HEADROOM = 0.35

/** The box around the faces that count; null when none does. */
export function faceBoxOf(faces: FoundFace[] | null | undefined): FaceBox | null {
  const real = (faces ?? []).filter(
    (f) => Number.isFinite(f.x) && Number.isFinite(f.y) && f.w > 0 && f.h > 0 && (Number(f.score) || 0) >= FACE_SCORE,
  )
  if (real.length === 0) return null
  const largest = Math.max(...real.map((f) => f.w * f.h))
  const kept = real.filter((f) => f.w * f.h >= largest * BACKGROUND_AREA)
  const x0 = Math.max(0, Math.min(...kept.map((f) => f.x)))
  const y0 = Math.max(0, Math.min(...kept.map((f) => f.y)))
  const x1 = Math.min(1, Math.max(...kept.map((f) => f.x + f.w)))
  const y1 = Math.min(1, Math.max(...kept.map((f) => f.y + f.h)))
  const r = (v: number) => Math.round(v * 10000) / 10000
  return x1 > x0 && y1 > y0 ? { x: r(x0), y: r(y0), w: r(x1 - x0), h: r(y1 - y0) } : null
}

const round3 = (v: number) => Math.round(v * 1000) / 1000

/**
 * One axis: the focal value (object-position, crop.ts) that puts the span
 * lo..hi in the middle of what shows, or, when the span is longer than what
 * shows, its start (`keepStart`, the top of the heads) or its middle.
 */
function axisFocal(drawn: number, slot: number, lo: number, hi: number, keepStart: boolean): number {
  if (drawn <= slot + 0.5) return 0.5
  const v = slot / drawn
  const fits = hi - lo <= v
  const start = fits || !keepStart ? (lo + hi) / 2 - v / 2 : lo
  return round3(Math.min(1 - v, Math.max(0, start)) / (1 - v))
}

/** The default focal point for a photo with faces in a slot of this shape at this zoom. */
export function faceFocal(face: FaceBox, photo: Size, slot: Size, zoom: number): { focalX: number; focalY: number } {
  const s = photoScale(photo, slot, zoom)
  return {
    focalX: axisFocal(photo.w * s, slot.w, face.x, face.x + face.w, false),
    focalY: axisFocal(photo.h * s, slot.h, Math.max(0, face.y - HEADROOM * face.h), face.y + face.h, true),
  }
}

/** Where a page photo is centered in a box of this size: its faces' default when it has one (PagePhoto.face), else its own focal point. */
export function focalOf(
  p: { photo: BookPhoto; focalX: number; focalY: number; zoom: number; face?: FaceBox | null },
  w: number,
  h: number,
): { focalX: number; focalY: number } {
  const px = p.face ? photoPixels(p.photo) : null
  if (!p.face || !px || w <= 0 || h <= 0) return { focalX: p.focalX, focalY: p.focalY }
  return faceFocal(p.face, px, { w, h }, p.zoom)
}

/**
 * Every photo a book uses or holds, as photo keys (journal ids, b:<book
 * photo id>): its items' photos (kept off a page or not) and its photo tray.
 * What Find faces checks.
 */
export function bookPhotoKeys(items: BookItem[] | null | undefined, rows: BookPhotoRow[] | null | undefined): string[] {
  const keys = new Set<string>()
  for (const it of items ?? []) for (const s of it.photo_ids) keys.add(s.photo_id)
  for (const r of rows ?? []) keys.add(bookPhotoKey(r.id))
  return [...keys]
}

/** A crop as it shows in a slot of this shape: with no focal point set by hand (`auto`), the faces' default. */
export function resolveCrop(crop: CropValue, photo: BookPhoto | null | undefined, slot: Size | null | undefined): CropValue {
  const px = crop.auto && photo?.face ? photoPixels(photo) : null
  if (!px || !photo?.face || !slot || slot.w <= 0 || slot.h <= 0) return crop
  return { ...crop, ...faceFocal(photo.face, px, slot, crop.zoom) }
}
