import type { ReactNode } from 'react'
import { formatNumber, formatSigned } from '../lib/format'
import styles from './Stat.module.css'

export type Metric = 'fitness' | 'fatigue' | 'form'

export type Delta = {
  value: number
  /** What the change is measured against, e.g. "vs last week". */
  period: string
  /** Which direction is good. "neither" for changes that are not good or bad by themselves. */
  better: 'up' | 'down' | 'neither'
}

type StatProps = {
  label: string
  value: number | null
  unit?: string
  decimals?: number
  delta?: Delta
  /** Ties the number to its line on a chart (same colour mark). */
  metric?: Metric
  /** Extra context under the number, e.g. a badge or "Season best". */
  hint?: ReactNode
  /** Show this text instead of a number, e.g. a date. */
  text?: string
}

/** One key number with its label. Use inside a StatStrip. */
export function Stat({ label, value, unit, decimals = 0, delta, metric, hint, text }: StatProps) {
  const missing = value === null && !text
  return (
    <div className={styles.stat}>
      <dt className={styles.label}>
        {metric && <span className={styles.metricMark} data-metric={metric} aria-hidden="true" />}
        {label}
      </dt>
      <dd className={styles.valueRow}>
        <span className={`${styles.value} num`} data-missing={missing || undefined}>
          {text ?? (missing ? '–' : formatNumber(value, decimals))}
        </span>
        {!missing && unit && <span className={styles.unit}>{unit}</span>}
        {missing && <span className={styles.unit}>No data</span>}
      </dd>
      {delta && !missing && <DeltaLine delta={delta} decimals={decimals} unit={unit} />}
      {hint && <dd className={styles.hint}>{hint}</dd>}
    </div>
  )
}

function DeltaLine({ delta, decimals, unit }: { delta: Delta; decimals: number; unit?: string }) {
  const direction = delta.value > 0 ? 'up' : delta.value < 0 ? 'down' : 'flat'
  const tone =
    direction === 'flat' || delta.better === 'neither' ? 'neutral' : direction === delta.better ? 'good' : 'bad'
  const arrow = direction === 'up' ? '▲' : direction === 'down' ? '▼' : '■'
  const words = direction === 'up' ? 'Up' : direction === 'down' ? 'Down' : 'No change'
  return (
    <dd className={styles.delta} data-tone={tone}>
      <span aria-hidden="true" className={styles.arrow}>
        {arrow}
      </span>
      <span className="visually-hidden">{words} </span>
      <span className="num">
        {direction === 'flat' ? '0' : formatSigned(delta.value, decimals)}
        {unit ? ` ${unit}` : ''}
      </span>{' '}
      <span className={styles.period}>{delta.period}</span>
    </dd>
  )
}

/** A row of key numbers in one bar, split by thin rules, like a timing board. */
export function StatStrip({ children, label }: { children: ReactNode; label: string }) {
  return (
    <dl className={styles.strip} aria-label={label}>
      {children}
    </dl>
  )
}
