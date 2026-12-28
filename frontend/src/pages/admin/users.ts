import type { ManagedUser } from '../../api'

/** What each role may do is decided by the server. */
export const ROLES: { role: ManagedUser['role']; label: string }[] = [
  { role: 'admin', label: 'Admin' },
  { role: 'coach', label: 'Coach' },
  { role: 'guest', label: 'Guest (no rider data)' },
]

/** Some old accounts have no name. */
export const displayName = (user: ManagedUser) => user.name || user.email

export type RoleFilter = ManagedUser['role'] | 'all'

/** The accounts with this role whose name or email has the text, in any case. */
export function findAccounts(accounts: ManagedUser[], search: string, role: RoleFilter): ManagedUser[] {
  const text = search.trim().toLowerCase()
  return accounts.filter(
    (user) =>
      (role === 'all' || user.role === role) &&
      (user.email.toLowerCase().includes(text) || (user.name ?? '').toLowerCase().includes(text)),
  )
}
