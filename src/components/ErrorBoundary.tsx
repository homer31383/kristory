import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * Catches a render error below it and shows a readable message with a
 * Reload button instead of a blank screen. Used around the book settings
 * screen and each live preview of the wording form.
 */
export class ErrorBoundary extends Component<
  { children: ReactNode; fallback?: (error: Error, reload: () => void) => ReactNode; label?: string },
  { error: Error | null }
> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.label ?? 'app'}] Render error:`, error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const reload = () => window.location.reload()
    if (this.props.fallback) return this.props.fallback(error, reload)
    return (
      <div className="rounded-xl border p-4 my-4 text-sm" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}>
        <p className="font-semibold mb-1">Something went wrong on this screen.</p>
        <p className="text-xs mb-3" style={{ color: 'var(--text-secondary)' }}>
          {error.message || 'Unknown error'}. Your saved work is not affected.
        </p>
        <button onClick={reload} className="px-4 py-2 rounded-lg text-xs font-medium text-white cursor-pointer" style={{ backgroundColor: 'var(--accent)' }}>
          Reload
        </button>
      </div>
    )
  }
}

/** A small boundary for one preview tile: the rest of the form keeps working. */
export function PreviewBoundary({ size, children }: { size: number; children: ReactNode }) {
  return (
    <ErrorBoundary
      label="book preview"
      fallback={(error, reload) => (
        <div
          className="rounded border flex flex-col items-center justify-center text-center p-2 gap-2"
          style={{ width: size, height: size, borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}
        >
          <span className="text-[11px]">This preview could not be drawn: {error.message || 'unknown error'}</span>
          <button onClick={reload} className="px-3 py-1.5 rounded-lg text-[11px] font-medium text-white cursor-pointer" style={{ backgroundColor: 'var(--accent)' }}>
            Reload
          </button>
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  )
}
