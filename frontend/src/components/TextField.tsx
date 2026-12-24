import { useId, type InputHTMLAttributes } from 'react'
import styles from './TextField.module.css'
import field from './field.module.css'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & { label: string }

/** A full-width text input, with its label inside the box. */
export function TextField({ label, ...rest }: Props) {
  const id = useId()
  return (
    <div className={field.box}>
      <label htmlFor={id} className={field.label}>
        {label}
      </label>
      <input id={id} className={styles.input} {...rest} />
    </div>
  )
}
