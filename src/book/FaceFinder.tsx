import { useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getStorageUrl } from '../lib/helpers'
import { useUser } from '../hooks/useUser'
import { saveFaces, useBookFaces } from '../hooks/useBookFaces'
import { faceBoxOf } from './faceCrop'
import type { BookPhoto } from './model'

/**
 * "Find faces" (book settings, 052): runs the on-device detector
 * (faceDetect.ts, loaded only now) on every photo of this book that has not
 * been checked yet, one at a time, and saves what it finds to
 * book_photo_faces, once per photo (a journal photo in two books is checked
 * once). Cancel stops after the photo in progress; running it again picks up
 * the rest. Nothing is uploaded: the photo is read from its display copy in
 * the browser and only the boxes are saved.
 */

const TRIES = 2

type Status = 'idle' | 'loading' | 'running' | 'cancelling' | 'done' | 'cancelled' | 'error'

export function FaceFinder({ photos }: { photos: BookPhoto[] }) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  const facesQ = useBookFaces(true)
  const faces = facesQ.data
  const [status, setStatus] = useState<Status>('idle')
  const [total, setTotal] = useState(0)
  const [done, setDone] = useState(0)
  const [failed, setFailed] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  const cancel = useRef(false)

  const counts = useMemo(() => {
    if (!faces) return null
    const checked = photos.filter((p) => faces.has(p.id))
    return { all: photos.length, checked: checked.length, withFaces: checked.filter((p) => !!faceBoxOf(faces.get(p.id))).length }
  }, [photos, faces])
  const todo = useMemo(() => (faces ? photos.filter((p) => !faces.has(p.id)) : []), [photos, faces])

  const run = async () => {
    cancel.current = false
    setMessage(null)
    setDone(0)
    setFailed(0)
    const jobs = todo
    setTotal(jobs.length)
    if (jobs.length === 0) {
      setStatus('done')
      return
    }
    setStatus('loading')
    let detect: typeof import('./faceDetect')
    try {
      detect = await import('./faceDetect')
    } catch {
      setStatus('error')
      setMessage('The face finder could not load. Reload the page and try again.')
      return
    }
    setStatus('running')
    let lastError = ''
    for (const p of jobs) {
      if (cancel.current) break
      let ok = false
      for (let t = 0; t < TRIES && !ok; t++) {
        try {
          const found = await detect.findFaces(getStorageUrl(p.storage_path))
          await saveFaces(p.id, found, detect.DETECTOR, user?.id ?? null)
          ok = true
        } catch (err) {
          lastError = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err)
        }
      }
      if (ok) setDone((n) => n + 1)
      else setFailed((n) => n + 1)
    }
    await queryClient.invalidateQueries({ queryKey: ['book-photo-faces'] })
    if (lastError) setMessage(`Last error: ${lastError}`)
    setStatus(cancel.current ? 'cancelled' : 'done')
  }

  const busy = status === 'loading' || status === 'running' || status === 'cancelling'
  const handled = done + failed
  const pct = total ? Math.round((handled / total) * 100) : 0

  return (
    <div className="mt-2" data-face-finder>
      {facesQ.isError ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          The faces could not be read. If this is a new build, migration 052 may not have run yet.
        </p>
      ) : !counts ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Counting the photos...</p>
      ) : (
        <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }} data-face-counts>
          {counts.checked} of {counts.all} photos in this book checked
          {counts.checked > 0 ? `, ${counts.withFaces} with faces` : ''}.
          {todo.length > 0 ? ` ${todo.length} still to check.` : ''}
        </p>
      )}
      {(busy || status === 'done' || status === 'cancelled') && total > 0 && (
        <>
          <div className="h-2 rounded-full overflow-hidden mb-1" style={{ backgroundColor: 'var(--border-card)' }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }} />
          </div>
          <div className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>
            {done} of {total} checked{failed ? `, ${failed} failed` : ''}
            {status === 'cancelling' ? '. Stopping after the photo in progress...' : ''}
            {status === 'cancelled' ? '. Stopped; run again to continue.' : ''}
          </div>
        </>
      )}
      {status === 'loading' && <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>Loading the face finder (about 1.5 MB, once)...</p>}
      {status === 'done' && failed > 0 && (
        <p className="text-xs mb-2" style={{ color: '#B23A35' }}>Some photos could not be checked. Run again to retry them.</p>
      )}
      {message && <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>{message}</p>}
      {busy ? (
        <button
          onClick={() => {
            cancel.current = true
            setStatus('cancelling')
          }}
          disabled={status !== 'running'}
          className="px-4 py-2 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50"
          style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 44 }}
        >
          Cancel
        </button>
      ) : (
        <button
          onClick={run}
          disabled={!counts || todo.length === 0}
          className="px-4 py-2 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', minHeight: 44 }}
          data-find-faces
        >
          {todo.length === 0 && counts ? 'Every photo checked' : status === 'cancelled' ? 'Resume' : `Find faces (${todo.length})`}
        </button>
      )}
    </div>
  )
}
