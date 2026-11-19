import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { BrandMark } from './BrandMark'
import { ConnectionStatus } from './ConnectionStatus'
import { NAV_ITEMS, OTHER_PAGES } from './nav'
import { PageTitleContext, type PageTitle } from './pageTitle'
import styles from './AppShell.module.css'

function pageTitle(pathname: string): string {
  const all = [...NAV_ITEMS, ...OTHER_PAGES]
  const match = all.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
  return match?.label ?? 'Page not found'
}

/** The page frame: sidebar navigation, top bar with the page title, and the page itself. */
export function AppShell() {
  const { pathname } = useLocation()
  // A page can name itself (e.g. a rider); otherwise the title comes from the menu.
  const [own, setOwn] = useState<PageTitle | null>(null)
  const title = own?.title ?? pageTitle(pathname)

  useEffect(() => {
    document.title = `${title} – Velodrome`
  }, [title])

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main">
        Skip to content
      </a>

      <aside className={styles.sidebar}>
        <NavLink to="/" className={styles.brand} aria-label="Velodrome home">
          <BrandMark />
          <span className={styles.brandName}>Velodrome</span>
        </NavLink>

        <nav className={styles.nav} aria-label="Main">
          <ul>
            {NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === '/'} className={styles.navLink}>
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
          {own?.back && (
            <>
              <Link to={own.back.to} className={styles.backLink}>
                {own.back.label}
              </Link>
              <span className={styles.crumbDivider} aria-hidden="true">
                /
              </span>
            </>
          )}
          <h1 className={styles.title}>{title}</h1>
        </header>
        <main id="main" className={styles.content} tabIndex={-1}>
          <PageTitleContext.Provider value={setOwn}>
            <Outlet />
          </PageTitleContext.Provider>
        </main>
      </div>
    </div>
  )
}
