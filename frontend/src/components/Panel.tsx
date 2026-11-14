import type { ReactNode } from 'react'
import { useId } from 'react'
import styles from './Panel.module.css'

type Props = {
  /** Panel heading. Omit for a bare panel (e.g. a stat strip). */
  title?: string
  /** One line under the title: what the panel shows, the period, the unit. */
  description?: ReactNode
  /** Controls on the right of the header (toggles, selects, buttons). */
  actions?: ReactNode
  /** Remove body padding, for tables and charts that run to the edges. */
  flush?: boolean
  /** Short note under the body: source, coverage, how a number is computed. */
  footnote?: ReactNode
  children: ReactNode
  className?: string
}

/** A titled section of a page. Most content on a page sits in a panel. */
export function Panel({ title, description, actions, flush = false, footnote, children, className }: Props) {
  const titleId = useId()
  return (
    <section
      className={[styles.panel, className].filter(Boolean).join(' ')}
      aria-labelledby={title ? titleId : undefined}
    >
      {(title || actions) && (
        <header className={styles.header}>
          <div className={styles.heading}>
            {title && (
              <h2 id={titleId} className={styles.title}>
                {title}
              </h2>
            )}
            {description && <p className={styles.description}>{description}</p>}
          </div>
          {actions && <div className={styles.actions}>{actions}</div>}
        </header>
      )}
      <div className={flush ? styles.bodyFlush : styles.body}>{children}</div>
      {footnote && <p className={styles.footnote}>{footnote}</p>}
    </section>
  )
}
