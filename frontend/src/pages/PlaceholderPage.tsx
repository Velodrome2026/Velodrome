import styles from './PlaceholderPage.module.css'

type Props = {
  description: string
  /** Which build step fills this page, e.g. "Step 6". */
  comingIn: string
}

/** Stand-in for a page that a later build step fills. */
export function PlaceholderPage({ description, comingIn }: Props) {
  return (
    <section className={styles.placeholder}>
      <p className={styles.description}>{description}</p>
      <p className={styles.note}>This page is built in {comingIn}.</p>
    </section>
  )
}
