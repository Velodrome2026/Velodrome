import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import styles from './Button.module.css'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** primary: the one main action on a page. secondary: other actions. */
  variant?: 'primary' | 'secondary'
  icon?: ReactNode
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant = 'secondary', icon, children, type = 'button', ...rest }: Props) {
  return (
    <button type={type} className={styles.button} data-variant={variant} {...rest}>
      {icon}
      <span>{children}</span>
    </button>
  )
}
