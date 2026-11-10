import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { ConnectionStatus } from './ConnectionStatus'
import { NAV_ITEMS } from './nav'
import styles from './AppShell.module.css'

/** The page frame: sidebar navigation, top bar with the page title, and the page itself. */
export function AppShell() {
  const { pathname } = useLocation()
  const current = NAV_ITEMS.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
  const title = current?.label ?? 'Page not found'

  useEffect(() => {
    document.title = `${title} · Velodrome`
  }, [title])

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main">
        Skip to content
      </a>

      <aside className={styles.sidebar}>
        <div className={styles.brand}>
          <svg className={styles.brandMark} width="28" height="20" viewBox="0 0 28 20" aria-hidden="true">
            {/* A velodrome track, seen from above. */}
            <rect x="1.5" y="1.5" width="25" height="17" rx="8.5" fill="none" stroke="currentColor" strokeWidth="3" />
            <rect x="7.5" y="7.5" width="13" height="5" rx="2.5" fill="currentColor" opacity="0.35" />
          </svg>
          <span className={styles.brandName}>Velodrome</span>
        </div>

        <nav className={styles.nav} aria-label="Main">
          <ul>
            {NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} className={styles.navLink}>
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className={styles.sidebarFooter}>
          <ConnectionStatus />
        </div>
      </aside>

      <div className={styles.main}>
        <header className={styles.topbar}>
          <h1 className={styles.title}>{title}</h1>
        </header>
        <main id="main" className={styles.content} tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
