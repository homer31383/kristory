import { photoPixels } from '../model'
import { photoBox } from '../crop'
import { turnedElement } from '../rotate'
import { SCRIM_PAD, scrimBackground } from '../coverLook'
import type { PagePhoto } from '../paginate'

const FAINT_FILTER = 'grayscale(1) brightness(0.62) contrast(1.15)'

/**
 * Cover B's faint photo when the photo is turned on a page (rotate.ts): the
 * file drawn turned inside the cover's photo box, cropped around the cover's
 * focal point, with the same look (grey, darker, blended) as the plain one.
 * `plain`: the photo in full color with no blend (photo-only covers, coverLook.ts).
 */
export function TurnedCoverPhoto({ photo, box, src, opacity, plain = false }: { photo: PagePhoto; box: { x: number; y: number; w: number; h: number }; src: string; opacity: number; plain?: boolean }) {
  const px = photoPixels(photo.photo)
  const turn = photo.photo.turn
  if (!px || !turn) return null
  const frame = { w: box.w, h: box.h }
  const el = turnedElement(frame, photoBox(px, frame, photo.focalX, photo.focalY, 1), turn, true)
  return (
    <div
      aria-hidden="true"
      style={plain ? { position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, overflow: 'hidden', opacity } : { position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, overflow: 'hidden', mixBlendMode: 'luminosity', opacity }}
      data-cover-photo={plain ? 'color' : undefined}
    >
      <img
        src={src}
        alt=""
        style={plain ? { position: 'absolute', left: el.left, top: el.top, width: el.width, height: el.height, maxWidth: 'none', transform: el.transform } : { position: 'absolute', left: el.left, top: el.top, width: el.width, height: el.height, maxWidth: 'none', transform: el.transform, filter: FAINT_FILTER }}
      />
    </div>
  )
}

/**
 * A cover's photo in full color (photo-only covers, coverLook.ts): style B's
 * photo above 60 percent and style A's photo, cover fit over the cover's
 * photo box (the whole cover, or 0.25 in in from the trim under Strict), at
 * its opacity; turned or straightened as it is on its page.
 */
export function CoverColorPhoto({ photo, box, src, opacity }: { photo: PagePhoto; box: { x: number; y: number; w: number; h: number }; src: string; opacity: number }) {
  if (photo.photo.turn) return <TurnedCoverPhoto photo={photo} box={box} src={src} opacity={opacity} plain />
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      data-cover-photo="color"
      style={{
        position: 'absolute',
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        objectFit: 'cover',
        objectPosition: `${Math.round(photo.focalX * 100)}% ${Math.round(photo.focalY * 100)}%`,
        opacity,
      }}
    />
  )
}

/** A soft wash behind one cover element so its words read over a strong photo; its host gets SCRIM_HOST. */
export function Scrim({ tone }: { tone: 'dark' | 'light' }) {
  return (
    <span
      aria-hidden="true"
      data-cover-scrim
      style={{ position: 'absolute', left: -SCRIM_PAD.x, right: -SCRIM_PAD.x, top: -SCRIM_PAD.y, bottom: -SCRIM_PAD.y, zIndex: -1, background: scrimBackground(tone), pointerEvents: 'none' }}
    />
  )
}
