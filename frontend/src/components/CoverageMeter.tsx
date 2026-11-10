import styles from './CoverageMeter.module.css'

type Props = {
  /** Share 0–1, or null when there is nothing to measure (e.g. no rides). */
  value: number | null
  /** What is covered, for screen readers: "rides with power data". */
  label: string
}

type CoverageLevel = 'none' | 'low' | 'partial' | 'good'

/** Good from 70%, partial from 30%. Thresholds for showing gaps, not for judging riders. */
function coverageLevel(value: number): CoverageLevel {
  if (value <= 0) return 'none'
  if (value < 0.3) return 'low'
  if (value < 0.7) return 'partial'
  return 'good'
}

/** How much of some data exists: a short bar plus the percentage. Never colour alone. */
export function CoverageMeter({ value, label }: Props) {
  if (value === null) {
    return (
      <span className={styles.na} title="No rides to measure">
        –
      </span>
    )
  }
  const level = coverageLevel(value)
  const percent = Math.round(value * 100)
  const text = level === 'none' ? 'None' : percent === 0 ? '<1%' : `${percent}%`
  return (
    <span className={styles.meter} data-level={level}>
      <span
        className={styles.track}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={text}
      >
        <span className={styles.fill} style={{ width: `${Math.max(percent, level === 'none' ? 0 : 4)}%` }} />
      </span>
      <span className={`${styles.value} num`}>{text}</span>
    </span>
  )
}
