import { useState, type FormEvent } from 'react'
import nsnLogo from '../assets/nsn-logo.png'
import { Button } from '../components/Button'
import { TextField } from '../components/TextField'
import styles from './LoginPage.module.css'
import { SignupPage } from './SignupPage'

type Props = { expired: boolean; onLogin: (email: string, password: string) => Promise<void> }

/** Shown at every address while nobody is signed in, so signing in opens the page that was asked for. */
export function LoginPage({ expired, onLogin }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [isSending, setSending] = useState(false)
  const [isSigningUp, setSigningUp] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError(null)
    setSending(true)
    try {
      await onLogin(String(form.get('email')), String(form.get('password')))
    } catch (failure) {
      setError((failure as Error).message)
      setSending(false)
    }
  }

  if (isSigningUp) return <SignupPage onBack={() => setSigningUp(false)} />
  return (
    <main className={styles.page}>
      <title>Sign in - Velodrome</title>
      <form className={styles.card} onSubmit={submit}>
        <img src={nsnLogo} alt="NSN Cycling Team" className={styles.logo} />
        <h1 className={styles.title}>Sign in to Velodrome</h1>
        {expired && !error && (
          <p className={styles.notice} role="status">
            Session expired. Please sign in again.
          </p>
        )}
        <TextField label="Email" name="email" type="email" autoComplete="username" required autoFocus />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <Button variant="primary" type="submit" disabled={isSending}>
          Sign in
        </Button>
        <Button
          onClick={() => {
            setError(null)
            setSigningUp(true)
          }}
        >
          Create an account
        </Button>
      </form>
    </main>
  )
}
