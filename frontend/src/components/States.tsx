import type { ReactNode } from 'react'
import { Button } from './Button'
import styles from './States.module.css'

/** Grey placeholder shapes while data loads. Keeps the layout from jumping when data arrives. */
export function Skeleton({ height = 240, label = 'Loading' }: { height?: number; label?: string }) {
  return (
    <div className={styles.skeleton} style={{ height }} role="status" aria-live="polite">
      <span className="visually-hidden">{label}…</span>
      <div className={styles.skeletonBars} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  )
}

type MessageProps = {
  title: string
  children?: ReactNode
  action?: ReactNode
  height?: number
}

/** Nothing to show yet. Say why, and what to do next if there is something to do. */
export function EmptyState({ title, children, action, height }: MessageProps) {
  return (
    <div className={styles.message} style={height ? { minHeight: height } : undefined}>
      <svg className={styles.icon} width="32" height="22" viewBox="0 0 28 20" aria-hidden="true">
        <rect x="1" y="1" width="26" height="18" rx="9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" />
      </svg>
      <p className={styles.title}>{title}</p>
      {children && <p className={styles.body}>{children}</p>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  )
}

type ErrorProps = {
  title?: string
  /** What went wrong, in plain words, and how to fix it. */
  children?: ReactNode
  onRetry?: () => void
  height?: number
}

/** Something failed. Say what, and offer a way out. */
export function ErrorState({ title = 'This data could not be loaded', children, onRetry, height }: ErrorProps) {
  return (
    <div className={styles.message} data-tone="error" role="alert" style={height ? { minHeight: height } : undefined}>
      <svg className={styles.icon} width="22" height="22" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10 5.5v5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="10" cy="14" r="1" fill="currentColor" />
      </svg>
      <p className={styles.title}>{title}</p>
      {children && <p className={styles.body}>{children}</p>}
      {onRetry && (
        <div className={styles.action}>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  )
}

export type LoadStatus = 'loading' | 'error' | 'empty' | 'ready'

type DataStateProps = {
  status: LoadStatus
  /** Height kept while loading, empty or failed, so the page doesn't jump. */
  height?: number
  emptyTitle?: string
  emptyText?: ReactNode
  errorText?: ReactNode
  onRetry?: () => void
  children: ReactNode
}

/** Shows loading, empty or error in place of content, at the content's height. */
export function DataState({
  status,
  height = 240,
  emptyTitle = 'No data for this selection',
  emptyText,
  errorText,
  onRetry,
  children,
}: DataStateProps) {
  if (status === 'loading') return <Skeleton height={height} />
  if (status === 'error')
    return (
      <ErrorState height={height} onRetry={onRetry}>
        {errorText}
      </ErrorState>
    )
  if (status === 'empty')
    return (
      <EmptyState title={emptyTitle} height={height}>
        {emptyText}
      </EmptyState>
    )
  return <>{children}</>
}
