import { lazy, type ComponentType } from 'react'

const RELOAD_KEY = 'kristory-chunk-reload'

/** A failed dynamic import of a code chunk, as Chrome, Safari and Firefox word it. */
export function isChunkError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err)
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk .* failed/i.test(msg)
}

/**
 * React.lazy that retries the import once. After a deploy the old chunk
 * names are gone, so when the retry also fails with a chunk error the page
 * reloads once to pick up the new build (a session flag stops a loop);
 * anything else goes to the nearest error boundary.
 */
export function lazyRetry<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) { // eslint-disable-line @typescript-eslint/no-explicit-any
  return lazy(async () => {
    try {
      const mod = await load()
      sessionStorage.removeItem(RELOAD_KEY)
      return mod
    } catch (first) {
      if (!isChunkError(first)) throw first
      try {
        return await load()
      } catch (second) {
        if (isChunkError(second) && !sessionStorage.getItem(RELOAD_KEY)) {
          sessionStorage.setItem(RELOAD_KEY, '1')
          window.location.reload()
          return new Promise<never>(() => {})
        }
        throw second
      }
    }
  })
}
