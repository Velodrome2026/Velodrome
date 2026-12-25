import { useId, type InputHTMLAttributes, type Ref } from 'react'
import styles from './TextField.module.css'
import field from './field.module.css'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  label: string
  /** What is wrong with the text, under the field. */
  error?: string | null
  ref?: Ref<HTMLInputElement>
}

/** A full-width text input, with its label inside the box. */
export function TextField({ label, error, ...rest }: Props) {
  const id = useId()
  return (
    <div>
      <div className={field.box}>
        <label htmlFor={id} className={field.label}>
          {label}
        </label>
        <input
          id={id}
          className={styles.input}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          {...rest}
        />
      </div>
      {error && (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
