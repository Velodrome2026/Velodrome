import { useId, useRef, useState } from 'react'
import { formatDay, parseDay } from '../lib/dates'
import styles from './DateField.module.css'
import field from './field.module.css'
import { IconButton } from './IconButton'
import { CalendarIcon } from './icons'

type Props = {
  label: string
  /** Days are YYYY-MM-DD here, and day first on the screen. */
  value: string
  min: string
  max: string
  onChange: (day: string) => void
}

/**
 * One day, typed day first or picked in the browser's own calendar.
 *
 * The browser's date input shows dates in the browser's language, often month first. So the text is our own field,
 * and the browser's input is invisible behind it and only opens the calendar.
 */
export function DateField({ label, value, min, max, onChange }: Props) {
  const id = useId()
  const calendar = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(formatDay(value))
  const [error, setError] = useState<string | null>(null)
  const [shown, setShown] = useState(value)
  if (value !== shown) reset(value) // the day was changed elsewhere, e.g. by choosing another season

  function reset(day: string) {
    setShown(day)
    setDraft(formatDay(day))
    setError(null)
  }

  /** On Enter and on leaving the field, not on every key: "1/12/2026" is a day on the way to "15/12/2026". */
  function finishTyping() {
    const day = parseDay(draft)
    if (!day) return setError('Enter a date as dd/mm/yyyy')
    if (day < min || day > max) return setError(`Enter a date from ${formatDay(min)} to ${formatDay(max)}`)
    reset(value) // writes "9/12/2026" as "09/12/2026", also when the day stays the same
    if (day !== value) onChange(day)
  }

  return (
    <div className={styles.field}>
      <div className={field.box}>
        <label htmlFor={id} className={field.label}>
          {label}
        </label>
        <input
          ref={calendar}
          type="date"
          className={styles.calendar}
          tabIndex={-1}
          aria-hidden="true"
          value={value}
          min={min}
          max={max}
          onChange={(e) => {
            if (!e.target.value) return // the calendar's "Clear"
            reset(value)
            onChange(e.target.value)
          }}
        />
        <input
          id={id}
          className={styles.text}
          inputMode="numeric"
          autoComplete="off"
          placeholder="dd/mm/yyyy"
          value={draft}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && finishTyping()}
          onBlur={finishTyping}
        />
        <span className={styles.open}>
          <IconButton label={`Open the calendar: ${label}`} onClick={() => calendar.current?.showPicker()}>
            <CalendarIcon />
          </IconButton>
        </span>
      </div>
      {error && (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
