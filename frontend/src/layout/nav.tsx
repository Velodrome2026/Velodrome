import type { ReactNode } from 'react'
import { DashboardIcon, HelpIcon, MapIcon, UsersIcon } from '../components/icons'

export type NavItem = { to: string; label: string; icon: ReactNode; adminOnly?: boolean }

/** The header menu, in order. */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: <DashboardIcon /> },
  { to: '/maps', label: 'Maps', icon: <MapIcon /> },
  { to: '/help', label: 'Help', icon: <HelpIcon /> },
  { to: '/admin/users', label: 'Users', icon: <UsersIcon />, adminOnly: true },
]
