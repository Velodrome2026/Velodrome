import { useEffect, useState, type ReactNode } from 'react'
import { currentToken, getMe, postLogin, setToken, type User } from '../api'
import { ErrorState, LoadingState } from '../components/States'
import { load } from '../lib/load'
import { readStored, store } from '../lib/storage'
import { LoginPage } from '../pages/LoginPage'
import { SessionContext } from './session'
import styles from './SessionProvider.module.css'

const TOKEN_KEY = 'velodrome.token'

type State =
  /** A token was stored by an earlier visit or another tab, and the server is asked whose it is. */
  | { phase: 'checking'; token: string; error: string | null }
  | { phase: 'signed-out'; expired: boolean }
  | { phase: 'signed-in'; user: User }

const readToken = () => {
  const stored = readStored(TOKEN_KEY)
  return typeof stored === 'string' ? stored : null
}

const start = (token: string | null): State =>
  token === null ? { phase: 'signed-out', expired: false } : { phase: 'checking', token, error: null }

/** The login page, or the app once somebody is signed in. Signing out unmounts the app, and all its data with it. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(() => start(readToken()))

  useEffect(() => {
    if (state.phase !== 'checking' || state.error !== null) return
    setToken(state.token, endRefused)
    return load(
      getMe,
      (user) => setState({ phase: 'signed-in', user }),
      // A refused token has already signed the user out: that stays.
      (error) => setState((now) => (now.phase === 'checking' ? { ...now, error } : now)),
    )
  }, [state])

  useEffect(() => {
    /** The browser sends this event only to the other tabs. */
    function followOtherTab(event: StorageEvent) {
      if (event.key !== TOKEN_KEY && event.key !== null) return
      const token = readToken()
      if (token === currentToken()) return
      setToken(null)
      setState(start(token))
    }
    window.addEventListener('storage', followOtherTab)
    return () => window.removeEventListener('storage', followOtherTab)
  }, [])

  function endRefused(expired: boolean) {
    // Another tab may have stored a newer token already.
    if (readToken() === currentToken()) store(TOKEN_KEY, null)
    setToken(null)
    setState({ phase: 'signed-out', expired })
  }

  async function login(email: string, password: string) {
    const { access_token: token, user } = await postLogin(email, password)
    store(TOKEN_KEY, token)
    setToken(token, endRefused)
    setState({ phase: 'signed-in', user })
  }

  function logout() {
    store(TOKEN_KEY, null)
    setToken(null)
    setState({ phase: 'signed-out', expired: false })
  }

  const refresh = () => setState(start(currentToken()))

  if (state.phase === 'checking') {
    return (
      <main className={styles.page}>
        {state.error === null ? (
          <LoadingState />
        ) : (
          <ErrorState onRetry={() => setState({ ...state, error: null })}>{state.error}</ErrorState>
        )}
      </main>
    )
  }
  if (state.phase === 'signed-out') return <LoginPage expired={state.expired} onLogin={login} />
  return <SessionContext value={{ user: state.user, logout, refresh }}>{children}</SessionContext>
}
