import { createContext, useContext } from 'react'
import type { User } from '../api'

export type Session = {
  user: User
  logout: () => void
  /** Asks the server again who is signed in, after a change to their own account. Starts the app again. */
  refresh: () => void
}

export const SessionContext = createContext<Session | null>(null)

/** The signed-in user. SessionProvider shows the login page instead of its children while there is none. */
export function useSession(): Session {
  const session = useContext(SessionContext)
  if (!session) throw new Error('useSession needs a SessionProvider above it')
  return session
}
