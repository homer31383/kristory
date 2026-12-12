import { photoPixels } from '../model'
import { photoBox } from '../crop'
import { turnedElement } from '../rotate'
import type { PagePhoto } from '../paginate'

/**
 * Cover B's faint photo when the photo is turned on a page (rotate.ts): the
 * file drawn turned inside the cover's photo box, cropped around the cover's
 * focal point, with the same look (grey, darker, blended) as the plain one.
 */
export function TurnedCoverPhoto({ photo, box, src, opacity }: { photo: PagePhoto; box: { x: number; y: number; w: number; h: number }; src: string; opacity: number }) {
  const px = photoPixels(photo.photo)
  const turn = photo.photo.turn
  if (!px || !turn) return null
  const frame = { w: box.w, h: box.h }
  const el = turnedElement(frame, photoBox(px, frame, photo.focalX, photo.focalY, 1), turn, true)
  return (
    <div aria-hidden="true" style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, overflow: 'hidden', mixBlendMode: 'luminosity', opacity }}>
      <img
        src={src}
        alt=""
        style={{ position: 'absolute', left: el.left, top: el.top, width: el.width, height: el.height, maxWidth: 'none', transform: el.transform, filter: 'grayscale(1) brightness(0.62) contrast(1.15)' }}
      />
    </div>
  )
}
