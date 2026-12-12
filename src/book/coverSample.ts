import { photoPixels } from './model'
import { photoBox } from './crop'
import { turnedElement } from './rotate'
import type { PagePhoto } from './paginate'
import type { CoverTextSpot } from './coverLook'

/** The cover drawn at a quarter of its size for sampling (672 / 4). */
export const SAMPLE_PX = 168

type RGB = [number, number, number]

/**
 * Draws a cover photo as it prints over the square cover (cover fit around
 * its focal point, turned or straightened as on its page) on a small canvas,
 * and returns a reader of the pixels behind each text spot, 0 to 1 sRGB.
 * Null when the browser cannot read the image (a photo served without CORS).
 */
export function sampleCoverPhoto(img: HTMLImageElement, photo: PagePhoto): ((spot: CoverTextSpot) => RGB[]) | null {
  const px = photoPixels(photo.photo) ?? { w: img.naturalWidth, h: img.naturalHeight }
  if (!px.w || !px.h) return null
  const canvas = document.createElement('canvas')
  canvas.width = SAMPLE_PX
  canvas.height = SAMPLE_PX
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  const frame = { w: SAMPLE_PX, h: SAMPLE_PX }
  const box = photoBox(px, frame, photo.focalX, photo.focalY, 1)
  const turn = photo.photo.turn
  if (turn) {
    const el = turnedElement(frame, box, turn, true)
    ctx.translate(el.left + el.width / 2, el.top + el.height / 2)
    ctx.rotate(((turn.rotate + turn.straighten) * Math.PI) / 180)
    ctx.scale(el.scale, el.scale)
    ctx.drawImage(img, -el.width / 2, -el.height / 2, el.width, el.height)
  } else {
    ctx.drawImage(img, box.x, box.y, box.w, box.h)
  }
  let data: Uint8ClampedArray
  try {
    data = ctx.getImageData(0, 0, SAMPLE_PX, SAMPLE_PX).data
  } catch {
    return null
  }
  const k = SAMPLE_PX / 672
  return (spot) => {
    const out: RGB[] = []
    const x0 = Math.max(0, Math.floor(spot.rect.x * k))
    const y0 = Math.max(0, Math.floor(spot.rect.y * k))
    const x1 = Math.min(SAMPLE_PX, Math.ceil((spot.rect.x + spot.rect.w) * k))
    const y1 = Math.min(SAMPLE_PX, Math.ceil((spot.rect.y + spot.rect.h) * k))
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * SAMPLE_PX + x) * 4
        out.push([data[i] / 255, data[i + 1] / 255, data[i + 2] / 255])
      }
    return out
  }
}

/** Loads an image the canvas may read (crossOrigin anonymous); rejects when it cannot load. */
export function loadSampleImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('The photo could not be read.'))
    img.src = src
  })
}
