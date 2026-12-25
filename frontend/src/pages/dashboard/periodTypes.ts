import type { Granularity } from '../../api'

/** How long each point, bar or line of a chart is. */
export type PeriodType = Exclude<Granularity, 'range'>

export const PERIOD_TYPES: { value: PeriodType; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
]
