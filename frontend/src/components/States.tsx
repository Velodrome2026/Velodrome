import type { ReactNode } from 'react'
import { Button } from './Button'
import { ErrorIcon } from './icons'
import styles from './States.module.css'

/*
 * What an area shows instead of its content. Each one fills the area it is in, so the page
 * doesn't jump when the content arrives.
 */

export function LoadingState() {
  return (
    <div className={styles.state} role="status">
      <span className={styles.spinner} aria-hidden="true" />
      <p className={styles.body}>Loading data...</p>
    </div>
  )
}

type EmptyProps = {
  title: string
  icon?: ReactNode
  /** What to do next. */
  children?: ReactNode
  /** A button that does it, e.g. "Reset filter". */
  action?: ReactNode
}

/** Nothing to show yet, and what to do about it. */
export function EmptyState({ title, icon, children, action }: EmptyProps) {
  return (
    <div className={styles.state}>
      {icon && <span className={styles.icon}>{icon}</span>}
      <p className={styles.title}>{title}</p>
      {children && <p className={styles.body}>{children}</p>}
      {action}
    </div>
  )
}

type ErrorProps = {
  /** What went wrong, in plain words. */
  children: ReactNode
  onRetry?: () => void
}

export function ErrorState({ children, onRetry }: ErrorProps) {
  return (
    <div className={styles.state} role="alert">
      <span className={styles.icon} data-tone="error">
        <ErrorIcon />
      </span>
      <p className={styles.title}>This data could not be loaded</p>
      <p className={styles.body}>{children}</p>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  )
}
