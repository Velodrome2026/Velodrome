import { Link } from 'react-router'
import styles from './PlaceholderPage.module.css'

export function NotFoundPage() {
  return (
    <section className={styles.placeholder}>
      <p className={styles.description}>There is no page at this address.</p>
      <p className={styles.note}>
        Go to <Link to="/riders">Riders</Link>.
      </p>
    </section>
  )
}
