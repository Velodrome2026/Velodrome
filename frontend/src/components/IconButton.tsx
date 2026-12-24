import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import styles from './IconButton.module.css'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> & {
  /** What the button does: its tooltip, and its name for screen readers. */
  label: string
  children: ReactNode
  ref?: Ref<HTMLButtonElement>
}

/** A small button that shows only an icon. */
export function IconButton({ label, children, type = 'button', ...rest }: Props) {
  return (
    <button type={type} className={styles.button} aria-label={label} title={label} {...rest}>
      {children}
    </button>
  )
}
