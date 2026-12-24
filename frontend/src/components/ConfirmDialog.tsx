import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from './Button'
import styles from './ConfirmDialog.module.css'

type Props = {
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => void
  /** Also runs on Escape. */
  onCancel: () => void
}

/** Asks before doing something. The browser's own dialog keeps the keyboard inside and gives the focus back. */
export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel }: Props) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onClose={onCancel}>
      <h2 id={titleId} className={styles.title}>
        {title}
      </h2>
      <p>{children}</p>
      <div className={styles.buttons}>
        <Button onClick={() => dialog.current!.close()}>Cancel</Button>
        <Button variant="primary" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  )
}
