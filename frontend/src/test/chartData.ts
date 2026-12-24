import type { SummaryResult } from '../api'
import type { ChartData } from '../charts/chartData'
import type { ChartRider } from '../riders/riders'

export const ADA: ChartRider = { riderId: 1, name: 'Ada', color: 0, shape: 0 }
export const BEN: ChartRider = { riderId: 2, name: 'Ben', color: 1, shape: 0 }

type Values = (number | null)[]

export const result = (rider_id: number, series: number, values: Values, low: Values | null = null, high = low) => ({
  rider_id,
  series,
  values,
  low,
  high,
  top: null,
  uses_profile_weight: null,
})

export const climb = (periods: string[], ...results: SummaryResult['results']): ChartData => ({
  kind: 'line',
  granularity: 'day',
  metric: { name: 'Climb', unit: 'm' },
  summary: { periods, results },
})
