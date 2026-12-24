import { Outlet } from 'react-router'
import { Header } from './Header'
import styles from './AppShell.module.css'

/** The frame around every page: the header, and the page below it. */
export function AppShell() {
  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main" className={styles.main} tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  )
}
