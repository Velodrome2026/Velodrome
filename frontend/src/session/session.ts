import { createContext, useContext } from 'react'

/** The three roles in dbo.users (docs/data/database.md). */
export type Role = 'admin' | 'coach' | 'guest'

export type User = { name: string; role: Role }

export type Session = {
  /** null: nobody is signed in. */
  user: User | null
  logout: () => void
}

export const SessionContext = createContext<Session>({ user: null, logout: () => {} })

export const useSession = () => useContext(SessionContext)
