import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router'
import bguLogo from '../assets/bgu-logo.svg'
import cdaLabLogo from '../assets/cdalab-logo.png'
import nsnLogo from '../assets/nsn-logo.png'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { LockIcon, LogoutIcon } from '../components/icons'
import { useSession } from '../session/session'
import { NAV_ITEMS } from './nav'
import styles from './Header.module.css'

/** Logos, the menu, and who is signed in. The same on every page. */
export function Header() {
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
      <MainNav />
      <UserMenu />
    </header>
  )
}

function MainNav() {
  const isAdmin = useSession().user.role === 'admin'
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

function UserMenu() {
  const { user, logout } = useSession()
  const navigate = useNavigate()
  const [isLeaving, setLeaving] = useState(false)

  function leave() {
    logout()
    navigate('/') // the next user doesn't start on this user's page
  }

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
      <button
        type="button"
        className={styles.logout}
        onClick={() => setLeaving(true)}
        aria-label="Logout"
        title="Logout"
      >
        <LogoutIcon />
      </button>
      {isLeaving && (
        <ConfirmDialog
          title="Do you want to log out?"
          confirmLabel="Logout"
          onConfirm={leave}
          onCancel={() => setLeaving(false)}
        >
          This also signs you out in your other Velodrome tabs.
        </ConfirmDialog>
      )}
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
