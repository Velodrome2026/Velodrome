import { useState, type FormEvent } from 'react'
import nsnLogo from '../assets/nsn-logo.png'
import { postSignup } from '../api'
import { Button } from '../components/Button'
import { TextField } from '../components/TextField'
import styles from './LoginPage.module.css'

/** Asks for an account. Opened from the login page, which it looks like. */
export function SignupPage({ onBack }: { onBack: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [step, setStep] = useState<'form' | 'sending' | 'saved'>('form')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (step === 'sending') return
    const form = new FormData(event.currentTarget)
    const [name, email, password] = ['name', 'email', 'password'].map((key) => String(form.get(key)))
    if (password !== form.get('repeated')) {
      setError("The passwords don't match.")
      return
    }
    setError(null)
    setStep('sending')
    try {
      await postSignup({ name, email, password })
      setStep('saved')
    } catch (failure) {
      setError((failure as Error).message)
      setStep('form')
    }
  }

  return (
    <main className={styles.page}>
      <title>Create an account - Velodrome</title>
      <form className={styles.card} onSubmit={submit} onChange={() => setError(null)}>
        <img src={nsnLogo} alt="NSN Cycling Team" className={styles.logo} />
        <h1 className={styles.title}>Create an account</h1>
        {step === 'saved' ? (
          // True for a taken email too: the server doesn't say whether there already is an account.
          <p className={styles.notice} role="status">
            Your request was received. An admin must approve a new account before you can sign in. If this email already
            has an account or a request, nothing has changed.
          </p>
        ) : (
          <>
            <TextField label="Name" name="name" autoComplete="name" required autoFocus />
            <TextField label="Email" name="email" type="email" autoComplete="username" required />
            <TextField
              label="Password (at least 8 characters)"
              name="password"
              type="password"
              autoComplete="new-password"
              required
            />
            <TextField label="Repeat password" name="repeated" type="password" autoComplete="new-password" required />
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
            {/* Not `disabled`: that would drop the keyboard focus. `submit` ignores a second send. */}
            <Button variant="primary" type="submit" aria-disabled={step === 'sending'}>
              Send request
            </Button>
          </>
        )}
        {/* The key makes a new button, so the keyboard focus moves to it when the form is gone. */}
        <Button key={step === 'saved' ? 'saved' : 'form'} autoFocus={step === 'saved'} onClick={onBack}>
          Back to sign in
        </Button>
      </form>
    </main>
  )
}
