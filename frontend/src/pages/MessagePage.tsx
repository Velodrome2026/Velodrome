import type { ReactNode } from 'react'
import styles from './MessagePage.module.css'

/** A page with a title and a short message: not ready yet, not found, no access. */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.page}>
      <title>{`${title} - Velodrome`}</title>
      <h1 className={styles.title}>{title}</h1>
      <p>{children}</p>
    </section>
  )
}
