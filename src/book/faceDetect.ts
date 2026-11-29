import * as faceapi from '@vladmandic/face-api'
import type { FoundFace } from './faceCrop'

/**
 * The on-device face detector (Find faces in book settings, 052): face-api's
 * tiny face detector (@vladmandic/face-api, MIT, TensorFlow.js bundled,
 * Apache-2.0). This module is its own lazy chunk, left out of the PWA
 * precache (vite.config.ts), and loads only when Find faces runs. The model
 * (190 KB) is served from /models/faces/ in this app, never a CDN. Photos are
 * read from their display copy, scaled to MAX_EDGE, and nothing leaves the
 * device: only the boxes found are saved (book_photo_faces).
 */

/** Recorded with each result, so a later detector can tell its own rows apart. */
export const DETECTOR = 'face-api tiny 1.7.15'

const MODEL_URL = `${import.meta.env.BASE_URL}models/faces`
/** The longest edge the detector sees, in px. */
const MAX_EDGE = 800
/** The detector's own input size (a multiple of 32). */
const INPUT_SIZE = 512
/** Faces kept in the stored result; faceCrop.ts uses FACE_SCORE and up. */
const KEEP_SCORE = 0.35

let ready: Promise<void> | null = null

// face-api's typings list only part of the TensorFlow.js it bundles; these two are there at run time.
const tf = faceapi.tf as unknown as { setBackend(name: string): Promise<boolean>; ready(): Promise<void> }

/** Loads the backend and the model once; a failure lets the next call try again. */
function load(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      // WebGL where the device has it, else the plain CPU backend (slower, same result).
      const gl = await tf.setBackend('webgl').catch(() => false)
      if (!gl) await tf.setBackend('cpu')
      await tf.ready()
      await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL)
    })().catch((err) => {
      ready = null
      throw err
    })
  }
  return ready
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('The photo could not be read.'))
    img.src = url
  })
}

/** The faces in the photo at `url`, as fractions of the photo. */
export async function findFaces(url: string): Promise<FoundFace[]> {
  await load()
  const img = await loadImage(url)
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The photo could not be read.')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const found = await faceapi.detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions({ inputSize: INPUT_SIZE, scoreThreshold: KEEP_SCORE }))
  return found.map((d) => ({
    x: d.box.x / canvas.width,
    y: d.box.y / canvas.height,
    w: d.box.width / canvas.width,
    h: d.box.height / canvas.height,
    score: d.score,
  }))
}
