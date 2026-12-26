import { useId } from 'react'
import styles from './Slider.module.css'

type Props = {
  label: string
  /** 0 to 100. */
  value: number
  /** What the ends of the slider mean. */
  hint: string
  onChange: (value: number) => void
}

/** A percentage, with its number beside the label. */
export function Slider({ label, value, hint, onChange }: Props) {
  const id = useId()
  return (
    <div className={styles.slider}>
      <div className={styles.top}>
        <label htmlFor={id}>{label}</label>
        <span aria-hidden="true">{value}%</span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        value={value}
        aria-valuetext={`${value}%`}
        aria-describedby={`${id}-hint`}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <p id={`${id}-hint`} className={styles.hint}>
        {hint}
      </p>
    </div>
  )
}
