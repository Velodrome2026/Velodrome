import type { ReactNode } from 'react'
import styles from './SegmentedControl.module.css'

type Option<T> = {
  value: T
  label: string
  /** Shown instead of the label, which stays as the name and the tooltip. */
  icon?: ReactNode
}

type Props<T> = {
  /** What is being chosen, for screen readers. */
  label: string
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
}

/** A few choices side by side, with one chosen. For a longer list, use Select. */
export function SegmentedControl<T extends string | number>({ label, options, value, onChange }: Props<T>) {
  return (
    <div className={styles.control} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={styles.option}
          aria-pressed={option.value === value}
          aria-label={option.icon ? option.label : undefined}
          title={option.icon ? option.label : undefined}
          onClick={() => onChange(option.value)}
        >
          {option.icon ?? option.label}
        </button>
      ))}
    </div>
  )
}
