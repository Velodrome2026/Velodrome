import { NavLink } from 'react-router'
import bguLogo from '../assets/bgu-logo.svg'
import cdaLabLogo from '../assets/cdalab-logo.png'
import nsnLogo from '../assets/nsn-logo.png'
import { LockIcon, LogoutIcon } from '../components/icons'
import { useSession, type User } from '../session/session'
import { NAV_ITEMS } from './nav'
import styles from './Header.module.css'

/** Logos, the menu, and who is signed in. The same on every page. */
export function Header() {
  const { user, logout } = useSession()
  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <img src={nsnLogo} alt="NSN Cycling Team" className={styles.teamLogo} />
        <div className={styles.appName}>
          <span className={styles.name}>Velodrome</span>
          <span className={styles.tagline}>Performance analytics</span>
        </div>
        <img src={cdaLabLogo} alt="CDA Lab" className={styles.labLogo} />
        <img src={bguLogo} alt="Ben-Gurion University" className={styles.labLogo} />
      </div>
      <MainNav isAdmin={user?.role === 'admin'} />
      {user && <UserMenu user={user} onLogout={logout} />}
    </header>
  )
}

function MainNav({ isAdmin }: { isAdmin: boolean }) {
  return (
    <nav aria-label="Main">
      <ul className={styles.nav}>
        {NAV_ITEMS.filter((item) => isAdmin || !item.adminOnly).map((item) => (
          <li key={item.to}>
            <NavLink to={item.to} end={item.to === '/'} className={styles.navLink}>
              {item.icon}
              {item.label}
              {item.adminOnly && <LockIcon />}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function UserMenu({ user, onLogout }: { user: User; onLogout: () => void }) {
  return (
    <div className={styles.user}>
      <span className={styles.avatar} aria-hidden="true">
        {initials(user.name)}
      </span>
      <div className={styles.userText}>
        <span className={styles.userName} title={user.name}>
          {user.name}
        </span>
        <span className={styles.role}>{user.role}</span>
      </div>
      <button type="button" className={styles.logout} onClick={onLogout} aria-label="Logout" title="Logout">
        <LogoutIcon />
      </button>
    </div>
  )
}

/** "Dana Levi" and "dana_levi" both give DL. */
function initials(name: string): string {
  const words = name.split(/[\s._-]+/).filter(Boolean)
  return words
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('')
}
