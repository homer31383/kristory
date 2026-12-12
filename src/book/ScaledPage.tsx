import type { ReactNode } from 'react'
import { getStorageUrl } from '../lib/helpers'
import { turnedElement } from './rotate'
import { BookCoverView, BookPageView, type CoverData, type CoverStyle } from './layouts'
import { PAGE_PX } from './layouts/parts'
import { PhotoSourceContext } from './layouts/measure'
import { photoBox, type CropValue, type Size } from './crop'
import { type MatTone, useBookTheme } from './tokens'
import { photoPixels, type BookPhoto } from './model'
import { resolveCrop } from './faceCrop'
import type { BookPage } from './paginate'

/**
 * A finished page (the 672 px layout) scaled to `size` px with a CSS
 * transform, loading the display copies of the photos. The screen needs one
 * <BookDefs /> mounted for the watercolor filters.
 */
export function ScaledPage({ page, cover, size }: { page: BookPage; cover: CoverData; size: number }) {
  return (
    <Scaled size={size}>
      <BookPageView page={page} cover={cover} />
    </Scaled>
  )
}

/** A front or back cover, scaled the same way. */
export function ScaledCover({ which, style, cover, size }: { which: 'front' | 'back'; style: CoverStyle; cover: CoverData; size: number }) {
  return (
    <Scaled size={size}>
      <BookCoverView which={which} style={style} cover={cover} />
    </Scaled>
  )
}

function Scaled({ size, children }: { size: number; children: ReactNode }) {
  const scale = size / PAGE_PX
  return (
    <div style={{ width: size, height: size, overflow: 'hidden', flexShrink: 0, boxShadow: '0 1px 6px rgba(0,0,0,0.22)' }}>
      <div style={{ width: PAGE_PX, height: PAGE_PX, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        <PhotoSourceContext.Provider value="screen">{children}</PhotoSourceContext.Provider>
      </div>
    </div>
  )
}

/** One photo in the shape of its slot, cropped as it prints (on its mat below fill). */
export function SlotThumb({
  photo,
  slotIn,
  crop,
  mat,
  width,
}: {
  photo: BookPhoto
  slotIn: Size
  crop: CropValue
  mat: MatTone
  width: number
}) {
  const { mat: MAT } = useBookTheme()
  const height = Math.round((width * slotIn.h) / slotIn.w)
  const px = photoPixels(photo)
  // With no focal point set by hand, the faces' default for this shape (052).
  const c = resolveCrop(crop, photo, { w: width, h: height })
  const box = px ? photoBox(px, { w: width, h: height }, c.focalX, c.focalY, c.zoom) : null
  return (
    <div className="relative overflow-hidden flex-shrink-0" style={{ width, height, background: MAT[mat].color }}>
      <img
        src={getStorageUrl(photo.storage_path)}
        alt=""
        loading="lazy"
        draggable={false}
        style={
          box && photo.turn
            ? (() => {
                // Turned in the book (rotate.ts): the file drawn turned to fill its turned box.
                const el = turnedElement({ w: width, h: height }, box, photo.turn, c.zoom >= 1)
                return { position: 'absolute', left: el.left, top: el.top, width: el.width, height: el.height, maxWidth: 'none', transform: el.transform }
              })()
            : box
            ? { position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, maxWidth: 'none' }
            : { width: '100%', height: '100%', objectFit: 'cover' }
        }
      />
    </div>
  )
}
