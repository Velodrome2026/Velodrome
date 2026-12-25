import type { DateRange, Granularity, SummaryRequest, SummaryResult } from '../../../api'
import { addDays } from '../../../lib/dates'
import type { ChartRider } from '../../../riders/riders'
import type { Summary } from './definition'

/*
 * Made-up answers for the preview of a new graph, in the shape of POST /api/summary. The preview draws them with the
 * code of the real chart, so what it shows is what the graph will look like.
 */

export const SAMPLE_RIDERS: ChartRider[] = ['Rider A', 'Rider B', 'Rider C'].map((name, i) => ({
  riderId: i + 1,
  name,
  color: i,
  shape: i,
}))

/** Long enough for a few periods of each kind. */
export const SAMPLE_DATES: Record<Granularity, DateRange> = {
  range: { start: '2024-03-04', end: '2024-03-31' },
  day: { start: '2024-03-04', end: '2024-03-31' },
  week: { start: '2024-03-04', end: '2024-05-26' },
  month: { start: '2024-01-01', end: '2024-12-31' },
  year: { start: '2021-01-01', end: '2024-12-31' },
}

/** An ordinary ride, by the end of the metric's key. */
const TYPICAL: [end: string, value: number][] = [
  ['_wkg', 5],
  ['weight_kg', 68],
  ['_w', 340],
  ['_km', 120],
  ['_m', 1500],
  ['duration_h', 4],
  ['tss', 150],
  ['calories', 2800],
  ['_kj', 2600],
  ['_c', 17],
]
const typical = (metric: string) => TYPICAL.find(([end]) => metric.endsWith(end))?.[1] ?? 0.8

/** Repeatable, between 0 and 1. */
const noise = (seed: number) => Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1

const COMBINE: Record<Summary, (values: number[]) => number> = {
  sum: (values) => values.reduce((sum, v) => sum + v, 0),
  mean: (values) => values.reduce((sum, v) => sum + v, 0) / values.length,
  max: (values) => Math.max(...values),
  min: (values) => Math.min(...values),
  count: (values) => values.length,
}

/** Like the server's `period_start`: weeks start on Monday, and a range is one period. */
function periodStart(day: string, granularity: Granularity, start: string): string {
  if (granularity === 'week') return addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7))
  if (granularity === 'month') return `${day.slice(0, 7)}-01`
  if (granularity === 'year') return `${day.slice(0, 4)}-01-01`
  return granularity === 'range' ? start : day
}

export function sampleSummary({ start_date, end_date, rider_ids, granularity, series }: SummaryRequest): SummaryResult {
  const days: { day: string; period: string; seed: number }[] = []
  for (let day = start_date; day <= end_date; day = addDays(day, 1)) {
    days.push({ day, period: periodStart(day, granularity, start_date), seed: Date.parse(day) / 86_400_000 })
  }
  const periods = [...new Set(days.map((d) => d.period))]
  const results = rider_ids.flatMap((rider_id) =>
    series.map(({ metric, day_summary, period_summary, band, top }, i) => {
      const ofDays = new Map<string, number[]>()
      const rides = new Map<string, number[]>()
      const best: { day: string; value: number }[] = []
      for (const { day, period, seed } of days) {
        const at = (n: number) => noise(seed * 3 + rider_id * 17 + i * 29 + n * 7)
        if (at(0) < 0.2) continue // a day off
        const values = Array.from({ length: at(1) < 0.15 ? 2 : 1 }, (_, n) => typical(metric) * (0.7 + 0.6 * at(n + 2)))
        const value = COMBINE[day_summary](values)
        best.push({ day, value })
        ofDays.set(period, [...(ofDays.get(period) ?? []), value])
        rides.set(period, [...(rides.get(period) ?? []), ...values.flatMap((v) => (band ? [v * 0.85, v * 1.15] : [v]))])
      }
      const perPeriod = (from: Map<string, number[]>, summary: Summary) =>
        periods.map((period) => {
          const found = from.get(period)
          return found ? COMBINE[summary](found) : null
        })
      return {
        rider_id,
        series: i,
        values: perPeriod(ofDays, period_summary ?? (day_summary === 'count' ? 'sum' : day_summary)),
        low: band ? perPeriod(rides, 'min') : null,
        high: band ? perPeriod(rides, 'max') : null,
        top: top ? best.toSorted((a, b) => b.value - a.value).slice(0, top) : null,
        uses_profile_weight: null,
      }
    }),
  )
  return { periods, results }
}
