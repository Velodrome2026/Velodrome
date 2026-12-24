import { useState, type ReactNode } from 'react'
import { SessionContext, type User } from './session'

// Stands in for the login until #25. Vite drops it from production builds, where nobody is signed in.
const DEV_USER: User | null = import.meta.env.DEV ? { name: 'Dev User', role: 'admin' } : null

/** Who is signed in. #25 replaces the fixed user with the real login. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState(DEV_USER)
  return <SessionContext value={{ user, logout: () => setUser(null) }}>{children}</SessionContext>
}
