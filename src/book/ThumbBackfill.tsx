import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { getStorageUrl, resizeImageSized, THUMB_MAX_EDGE, THUMB_QUALITY, thumbPathFor } from '../lib/helpers'

/**
 * "Generate thumbnails": makes the 400 px thumbnail (migration 040) for every
 * journal and book photo that has none. Each photo's display copy is
 * downloaded, resized in the browser, uploaded to thumbs/<display path> and
 * recorded in thumb_path, and only thumb_path, only while it is still null.
 * Three at a time, up to three tries each. Cancel stops after the photos in
 * flight; running it again picks up whatever is still missing, so it is safe
 * to repeat and resumes where it stopped.
 */

const CONCURRENCY = 3
const TRIES = 3
const PAGE = 1000

type Table = 'entry_photos' | 'book_photos'
interface Job {
  table: Table
  id: string
  /** The display copy's path, which the thumbnail is made from and named after. */
  src: string
}

async function missing(table: Table): Promise<Job[]> {
  const col = table === 'entry_photos' ? 'storage_path' : 'path'
  const out: Job[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select(`id, ${col}`).is('thumb_path', null).order('id').range(from, from + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as unknown as Record<string, string>[]
    for (const r of rows) if (r[col]) out.push({ table, id: r.id, src: r[col] })
    if (rows.length < PAGE) return out
  }
}

async function makeThumb(job: Job): Promise<void> {
  const res = await fetch(getStorageUrl(job.src))
  if (!res.ok) throw new Error(`Download failed (${res.status})`)
  const blob = await res.blob()
  const small = await resizeImageSized(new File([blob], 'photo.jpg', { type: blob.type || 'image/jpeg' }), THUMB_MAX_EDGE, THUMB_QUALITY)
  const path = thumbPathFor(job.src)
  // upsert: a file left by an earlier, interrupted run is simply replaced.
  const { error: upErr } = await supabase.storage.from('kristory-photos').upload(path, small.blob, { contentType: 'image/jpeg', upsert: true })
  if (upErr) throw upErr
  const { error } = await supabase.from(job.table).update({ thumb_path: path }).eq('id', job.id).is('thumb_path', null)
  if (error) throw error
}

type Status = 'idle' | 'counting' | 'running' | 'cancelling' | 'done' | 'cancelled' | 'error'

export function ThumbBackfill() {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<Status>('idle')
  const [total, setTotal] = useState(0)
  const [done, setDone] = useState(0)
  const [failed, setFailed] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  const cancel = useRef(false)

  const run = async () => {
    cancel.current = false
    setMessage(null)
    setDone(0)
    setFailed(0)
    setStatus('counting')
    let jobs: Job[]
    try {
      jobs = [...(await missing('entry_photos')), ...(await missing('book_photos'))]
    } catch (err) {
      setStatus('error')
      setMessage(err instanceof Error ? err.message : 'Could not list the photos.')
      return
    }
    setTotal(jobs.length)
    if (jobs.length === 0) {
      setStatus('done')
      return
    }
    setStatus('running')
    let next = 0
    let lastError = ''
    const worker = async () => {
      while (!cancel.current && next < jobs.length) {
        const job = jobs[next++]
        let ok = false
        for (let t = 0; t < TRIES && !ok; t++) {
          try {
            await makeThumb(job)
            ok = true
          } catch (err) {
            lastError = err instanceof Error ? err.message : String(err)
            if (t < TRIES - 1) await new Promise((r) => setTimeout(r, 800 * (t + 1)))
          }
        }
        if (ok) setDone((n) => n + 1)
        else setFailed((n) => n + 1)
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))
    for (const key of ['book-entries', 'book-photos', 'book-extra-photos', 'journal-photos', 'entry', 'entries']) {
      queryClient.invalidateQueries({ queryKey: [key] })
    }
    if (lastError) setMessage(`Last error: ${lastError}`)
    setStatus(cancel.current ? 'cancelled' : 'done')
  }

  const busy = status === 'counting' || status === 'running' || status === 'cancelling'
  const handled = done + failed
  const pct = total ? Math.round((handled / total) * 100) : 0

  return (
    <div>
      <div className="text-sm font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>Thumbnails</div>
      <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
        Small 400 px copies make the review screen, filmstrip and photo trays load faster. New photos get one when they are
        uploaded; this makes them for older journal and book photos (all books). Safe to stop and run again.
      </p>
      {(busy || status === 'done' || status === 'cancelled') && total > 0 && (
        <>
          <div className="h-2 rounded-full overflow-hidden mb-1" style={{ backgroundColor: 'var(--border-card)' }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }} />
          </div>
          <div className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>
            {done} of {total} made{failed ? `, ${failed} failed` : ''}
            {status === 'cancelling' ? '. Stopping after the photos in progress...' : ''}
            {status === 'cancelled' ? '. Stopped; run again to continue.' : ''}
          </div>
        </>
      )}
      {status === 'counting' && <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>Finding photos without a thumbnail...</p>}
      {status === 'done' && total === 0 && <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>Every photo has a thumbnail.</p>}
      {status === 'done' && failed > 0 && (
        <p className="text-xs mb-2" style={{ color: '#B23A35' }}>Some photos failed after three tries. Run again to retry them.</p>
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
          style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
        >
          Cancel
        </button>
      ) : (
        <button onClick={run} className="px-4 py-2 rounded-lg text-xs font-medium text-white cursor-pointer" style={{ backgroundColor: 'var(--accent)' }}>
          {status === 'cancelled' ? 'Resume' : status === 'done' && failed > 0 ? 'Retry failed' : 'Generate thumbnails'}
        </button>
      )}
    </div>
  )
}
