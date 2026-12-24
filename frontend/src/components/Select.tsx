import { useId, type SelectHTMLAttributes } from 'react'
import { ChevronDownIcon } from './icons'
import styles from './Select.module.css'
import field from './field.module.css'

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & { label: string }

/** A full-width menu for choosing one of many, with its label inside the box. The browser's own select. */
export function Select({ label, children, ...rest }: Props) {
  const id = useId()
  return (
    <div className={field.box}>
      <label htmlFor={id} className={field.label}>
        {label}
      </label>
      <select id={id} className={styles.select} {...rest}>
        {children}
      </select>
      <span className={styles.chevron}>
        <ChevronDownIcon />
      </span>
    </div>
  )
}
