import { readTakenAt, withTakenAt } from './exifTime'
import { format, parse, isValid } from 'date-fns'
import DOMPurify from 'dompurify'

export function formatDateHeading(dateStr: string): string {
  const date = parse(dateStr, 'yyyy-MM-dd', new Date())
  return format(date, 'EEEE, MMMM d, yyyy')
}

export function formatDateShort(dateStr: string): string {
  const date = parse(dateStr, 'yyyy-MM-dd', new Date())
  return format(date, 'MMM d, EEEE')
}

export function formatMonthYear(dateStr: string): string {
  const date = parse(dateStr, 'yyyy-MM-dd', new Date())
  return format(date, 'MMMM yyyy')
}

export function getTodayString(): string {
  return format(new Date(), 'yyyy-MM-dd')
}

export function isValidDate(dateStr: string): boolean {
  const date = parse(dateStr, 'yyyy-MM-dd', new Date())
  return isValid(date)
}

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'b', 'i'],
    ALLOWED_ATTR: [],
  })
}

export function truncateText(text: string, maxLength: number): string {
  const stripped = text.replace(/<[^>]*>/g, '')
  if (stripped.length <= maxLength) return stripped
  return stripped.slice(0, maxLength).trim() + '...'
}

export async function resizeImage(file: File, maxWidth = 1600, quality = 0.85): Promise<Blob> {
  return (await resizeImageSized(file, maxWidth, quality)).blob
}

/** resizeImage plus the output's pixel size and the source's long edge. */
export async function resizeImageSized(
  file: File,
  maxWidth = 1600,
  quality = 0.85,
): Promise<{ blob: Blob; width: number; height: number; sourceLongEdge: number; sourceWidth: number; sourceHeight: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const canvas = document.createElement('canvas')
    const objectUrl = URL.createObjectURL(file)

    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      console.error(`[resizeImage] Loaded ${img.width}x${img.height}`)
      const scale = Math.min(1, maxWidth / Math.max(img.width, img.height))
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      console.error(`[resizeImage] Canvas ${canvas.width}x${canvas.height}, scale=${scale.toFixed(2)}`)
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('Failed to get canvas 2d context'))
        return
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      canvas.toBlob(
        (blob) => {
          if (blob) {
            console.error(`[resizeImage] Blob created: ${blob.size} bytes`)
            resolve({
              blob,
              width: canvas.width,
              height: canvas.height,
              sourceLongEdge: Math.max(img.width, img.height),
              sourceWidth: img.width,
              sourceHeight: img.height,
            })
          } else {
            reject(new Error('canvas.toBlob returned null — image may be too large for this device'))
          }
        },
        'image/jpeg',
        quality
      )
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error(`Failed to load image (type=${file.type}, size=${file.size})`))
    }
    img.src = objectUrl
  })
}

export function getStorageUrl(path: string): string {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  return `${supabaseUrl}/storage/v1/object/public/kristory-photos/${path}`
}

/**
 * Display copy (1600 px, JPEG 0.85) plus, when the source is bigger than
 * 1600 px, a print copy (3000 px, JPEG 0.9) for the book builder.
 */
export async function preparePhotoUpload(file: File): Promise<{
  blob: Blob
  width: number
  height: number
  print: { blob: Blob; width: number; height: number } | null
  /** 400 px thumbnail for lists and trays (migration 040). */
  thumb: Blob
}> {
  const display = await resizeImageSized(file)
  const thumb = (await resizeImageSized(file, THUMB_MAX_EDGE, THUMB_QUALITY)).blob
  if (display.sourceLongEdge <= 1600) {
    return { blob: display.blob, width: display.width, height: display.height, print: null, thumb }
  }
  const print = await resizeImageSized(file, PRINT_COPY_MAX_EDGE, PRINT_COPY_QUALITY)
  return {
    blob: display.blob,
    width: display.width,
    height: display.height,
    print: { blob: print.blob, width: print.width, height: print.height },
    thumb,
  }
}

/**
 * A journal photo's upload files (preparePhotoUpload) plus its capture time
 * from EXIF (entry_photos.taken_at, 046). The EXIF read starts first, on the
 * original file (resizing strips EXIF), and runs alongside the resize; it is
 * never waited for more than EXIF_GRACE_MS after the resize, and missing,
 * unreadable or failing EXIF just gives takenAt null. `deps` is for tests.
 */
export async function prepareJournalUpload(
  file: File,
  deps: { prepare: typeof preparePhotoUpload; read: (file: Blob) => Promise<string | null>; graceMs?: number } = {
    prepare: preparePhotoUpload,
    read: readTakenAt,
  },
): Promise<Awaited<ReturnType<typeof preparePhotoUpload>> & { takenAt: string | null }> {
  const exif = deps.read(file)
  const { result, takenAt } = await withTakenAt(exif, deps.prepare(file), deps.graceMs)
  return { ...result, takenAt }
}

export const THUMB_MAX_EDGE = 400
export const THUMB_QUALITY = 0.8

/** Where a photo's thumbnail lives: thumbs/ plus its display path, in the same bucket. */
export function thumbPathFor(displayPath: string): string {
  return `thumbs/${displayPath}`
}

/** A photo's small image: the thumbnail when it exists, else the display copy. Never a Supabase transformation. */
export function photoThumbUrl(photo: { storage_path: string; thumb_path?: string | null }): string {
  return getStorageUrl(photo.thumb_path || photo.storage_path)
}

export const PRINT_COPY_MAX_EDGE = 3000
export const PRINT_COPY_QUALITY = 0.9
