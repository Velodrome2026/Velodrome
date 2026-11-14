import { useId } from 'react'
import styles from './Select.module.css'

export type Option<V extends string> = { value: V; label: string }

type Props<V extends string> = {
  label: string
  options: Option<V>[]
  value: V
  onChange: (value: V) => void
  /** Hide the label visually (it is still read by screen readers). Use when the context makes it obvious. */
  hideLabel?: boolean
}

/** A dropdown for picking one of many (season, rider, metric). Uses the browser's own select. */
export function Select<V extends string>({ label, options, value, onChange, hideLabel = false }: Props<V>) {
  const id = useId()
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : styles.label}>
        {label}
      </label>
      <div className={styles.control}>
        <select id={id} className={styles.select} value={value} onChange={(e) => onChange(e.target.value as V)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <svg className={styles.chevron} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M3 4.5 6 7.5l3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  )
}

type SegmentedProps<V extends string> = {
  label: string
  options: Option<V>[]
  value: V
  onChange: (value: V) => void
}

/** Two to four short options side by side, e.g. "W" and "W/kg". Radio buttons underneath. */
export function SegmentedControl<V extends string>({ label, options, value, onChange }: SegmentedProps<V>) {
  const name = useId()
  return (
    <fieldset className={styles.segmented}>
      <legend className="visually-hidden">{label}</legend>
      {options.map((o) => (
        <label key={o.value} className={styles.segment} data-checked={o.value === value || undefined}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
            className={styles.radio}
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  )
}
