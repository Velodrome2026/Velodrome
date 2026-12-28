import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '../../components/Button'
import { useModalDialog } from '../../components/useModalDialog'
import styles from './FormDialog.module.css'

type Props = {
  title: string
  submitLabel: string
  /** Saves the form. What it throws is shown, and the window stays open. */
  onSubmit: (form: FormData) => Promise<void>
  /** Also runs after saving, and on Escape. */
  onClose: () => void
  children: ReactNode
}

/** A small window with a few fields. It can't be closed while it saves. */
export function FormDialog({ title, submitLabel, onSubmit, onClose, children }: Props) {
  const titleId = useId()
  const [isSaving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { close, dialogProps } = useModalDialog(isSaving, onClose)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSaving) return
    setError(null)
    setSaving(true)
    try {
      await onSubmit(new FormData(event.currentTarget))
    } catch (failure) {
      setError((failure as Error).message)
      setSaving(false)
      return
    }
    close()
  }

  return (
    <dialog className={styles.dialog} aria-labelledby={titleId} {...dialogProps}>
      <form className={styles.form} onSubmit={submit}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {children}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.buttons}>
          <Button disabled={isSaving} onClick={close}>
            Cancel
          </Button>
          {/* Not `disabled`: that would drop the keyboard focus. `submit` ignores a second send. */}
          <Button variant="primary" type="submit" aria-disabled={isSaving}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </dialog>
  )
}
