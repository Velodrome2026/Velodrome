import { useId } from 'react'
import styles from './Select.module.css'

type Props = {
  label: string
  /** An ISO day, "2023-03-01". */
  value: string
  onChange: (value: string) => void
  /** Earliest and latest day that can be picked (ISO). */
  min?: string
  max?: string
  hideLabel?: boolean
}

/**
 * One day, picked with the browser's own date input (keyboard and calendar), styled like Select.
 * An emptied or incomplete field is ignored, so the value is always a whole day.
 */
export function DateField({ label, value, onChange, min, max, hideLabel = false }: Props) {
  const id = useId()
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : styles.label}>
        {label}
      </label>
      <input
        id={id}
        type="date"
        className={styles.date}
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value)
        }}
      />
    </div>
  )
}
