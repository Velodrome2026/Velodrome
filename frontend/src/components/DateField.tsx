import { useEffect, useId, useRef, useState } from 'react'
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
  /** Milliseconds without a change before a usable day is sent (Enter or leaving the field sends at once). */
  delay?: number
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * One day, picked with the browser's own date input (keyboard and calendar), styled like Select.
 *
 * The field keeps what is being typed as a draft: browsers report half-typed years ("0002-03-01")
 * and ignore min/max for typed dates. Only a whole day inside min/max is sent, once typing pauses
 * for `delay` ms, on Enter, or on leaving the field, so arrow keys and typing send one change, not
 * one per key. Leaving the field with an unusable draft puts the last sent day back.
 */
export function DateField({ label, value, onChange, min, max, hideLabel = false, delay = 600 }: Props) {
  const id = useId()
  const [draft, setDraft] = useState(value)
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    // A new value from outside (e.g. the other field moved this one): show it.
    setShown(value)
    setDraft(value)
  }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const usable = (v: string) => ISO_DAY.test(v) && (!min || v >= min) && (!max || v <= max)
  function send(v: string) {
    clearTimeout(timer.current)
    if (usable(v) && v !== value) onChange(v)
  }

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : styles.label}>
        {label}
      </label>
      <input
        id={id}
        type="date"
        className={styles.date}
        value={draft}
        min={min}
        max={max}
        aria-invalid={draft !== '' && !usable(draft) ? true : undefined}
        onChange={(e) => {
          const v = e.target.value
          setDraft(v)
          clearTimeout(timer.current)
          if (usable(v)) timer.current = setTimeout(() => send(v), delay)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') send(draft)
        }}
        onBlur={() => {
          if (usable(draft)) send(draft)
          else setDraft(value)
        }}
      />
    </div>
  )
}
