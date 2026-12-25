import { useMemo, useState } from 'react'
import type { Granularity, SummaryResult } from '../../api'
import type { ChartData, Metric } from '../../charts/chartData'
import { ChartCard } from '../../charts/ChartCard'
import { useChartRiders, type ChartRider } from '../../riders/riders'
import styles from './ChartSamplesPage.module.css'

/*
 * Every kind and state of the chart card, on made-up numbers, for the riders chosen in the panel.
 * Only in development: App.tsx leaves it out of the build. The real charts come with #36 onwards.
 */

const TOTALS: Metric[] = [
  { name: 'Distance', unit: 'km' },
  { name: 'Elevation gain', unit: 'm' },
  { name: 'TSS', unit: 'TSS' },
]
const DATES = { start: '2025-11-03', end: '2026-01-25' }
const DURATIONS = ['5 s', '10 s', '30 s', '1 min', '5 min', '10 min', '20 min', '30 min', '1 h', '3 h']

export function ChartSamplesPage() {
  const riders = useChartRiders()
  const [granularity, setGranularity] = useState<Granularity>('week')
  const [unit, setUnit] = useState('W/kg')
  const charts = useMemo(() => sampleCharts(riders, granularity, unit), [riders, granularity, unit])
  return (
    <div className={styles.page}>
      <title>Chart samples - Velodrome</title>
      <h1 className={styles.title}>Chart samples (made-up numbers)</h1>
      <div className={styles.grid}>
        <ChartCard title="Climb Trend" subtitle="Daily climb · m" dates={DATES} kind="line" riders={riders} data={charts.climb} />
        <ChartCard
          title="Average Ride Temperature"
          subtitle="Mean with the lowest and highest · °C"
          dates={DATES}
          kind="line"
          riders={riders}
          data={charts.temperature}
          settings={[
            {
              label: 'Granularity',
              value: granularity,
              choices: [
                { value: 'day', label: 'Day' },
                { value: 'week', label: 'Week' },
                { value: 'month', label: 'Month' },
              ],
              onChange: (value) => setGranularity(value as Granularity),
            },
          ]}
        />
        <ChartCard title="Trainings Total" subtitle="Whole range" dates={DATES} kind="bars" riders={riders} data={charts.totals} />
        <ChartCard title="Best Powers" subtitle="W/kg" dates={DATES} kind="bars" riders={riders} data={charts.powers} />
        <ChartCard
          title="Peak Power"
          subtitle={`Best power by duration · ${unit}`}
          dates={DATES}
          kind="radar"
          riders={riders}
          data={charts.radar}
          settings={[
            {
              label: 'Power',
              value: unit,
              choices: [
                { value: 'W/kg', label: 'Relative (W/kg)' },
                { value: 'W', label: 'Absolute (W)' },
              ],
              onChange: setUnit,
            },
          ]}
        />
        <ChartCard title="TSS per day" subtitle="TSS" dates={DATES} kind="scatter" riders={riders} data={charts.scatter} />
        <ChartCard title="TSS per week" subtitle="TSS" dates={DATES} kind="timeBars" riders={riders.slice(0, 1)} data={charts.timeBars} />
        <ChartCard title="Loading" subtitle="Still waiting" dates={DATES} kind="line" riders={riders} data={null} />
        <ChartCard title="Empty" subtitle="No values" dates={DATES} kind="line" riders={riders} data={charts.empty} />
        <ChartCard
          title="Error"
          subtitle="The request failed"
          dates={DATES}
          kind="line"
          riders={riders}
          data={null}
          error="The database is not available."
          onRetry={() => {}}
        />
      </div>
    </div>
  )
}

const addDays = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** Repeatable, between 0 and 1. */
const noise = (seed: number) => Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1

function sampleCharts(riders: ChartRider[], granularity: Granularity, unit: string) {
  const days = Array.from({ length: 84 }, (_, i) => addDays('2025-11-03', i)) // crosses New Year
  const periods = {
    day: days,
    week: days.filter((_, i) => i % 7 === 0),
    month: ['2025-11-01', '2025-12-01', '2026-01-01'],
  }[granularity as 'day' | 'week' | 'month']

  /** With days off, a week off around New Year, and one ride alone in the middle of it. */
  const isRest = (rider: number, i: number) => (i > 52 && i < 64 && i !== 58) || noise(rider + i * 3) < 0.15
  const overTime = (
    kind: 'line' | 'scatter' | 'timeBars',
    metric: Metric,
    at: string[],
    by: Granularity,
    value: (rider: number, i: number) => number | null,
    band = false,
  ): ChartData => {
    const results = riders.map(({ riderId }) => {
      const values = at.map((_, i) => value(riderId, i))
      const shift = (by: number) => (band ? values.map((v, i) => v && v + by * (1 + noise(i + riderId))) : null)
      return { rider_id: riderId, series: 0, values, low: shift(-3), high: shift(3), top: null, uses_profile_weight: null }
    })
    return { kind, granularity: by, metric, summary: { periods: at, results } }
  }
  const inTotal = (kind: 'bars' | 'radar', metrics: Metric[], value: (rider: number, metric: number) => number | null) => {
    const results: SummaryResult['results'] = riders.flatMap(({ riderId }) =>
      metrics.map((_, series) => ({
        rider_id: riderId,
        series,
        values: [value(riderId, series)],
        low: null,
        high: null,
        top: null,
        uses_profile_weight: null,
      })),
    )
    return { kind, metrics, summary: { periods: [days[0]], results } } satisfies ChartData
  }

  const watts = [1150, 1020, 720, 540, 410, 380, 355, 335, 310, 265]
  return {
    climb: overTime('line', { name: 'Climb', unit: 'm' }, days, 'day', (r, i) =>
      isRest(r, i) ? null : 400 + 2200 * noise(r * 7 + i),
    ),
    temperature: overTime('line', { name: 'Temperature', unit: '°C' }, periods, granularity, (r, i) =>
      periods.length < 20 ? (i === 8 ? null : 8 - i + 4 * noise(r + i)) : isRest(r, i) ? null : 9 - i / 7 + 4 * noise(r + i), true,
    ),
    totals: inTotal('bars', TOTALS, (r, m) => [2500, 41000, 1800][m] * (0.7 + 0.6 * noise(r + m))),
    powers: inTotal(
      'bars',
      ['5 s', '1 min', '5 min', '20 min'].map((name) => ({ name, unit: 'W/kg' })),
      (r, m) => (m === 1 && r === riders[0].riderId ? null : [16, 8.4, 6.2, 5.4][m] * (0.9 + 0.2 * noise(r + m))),
    ),
    // The second rider has no value for one duration: a gap, not a point in the centre.
    radar: inTotal('radar', DURATIONS.map((name) => ({ name, unit })), (r, m) =>
      m === 4 && r === riders[1]?.riderId ? null : (watts[m] * (0.8 + 0.3 * noise(r * 3 + m))) / (unit === 'W' ? 1 : 68),
    ),
    scatter: overTime('scatter', { name: 'TSS', unit: 'TSS' }, days, 'day', (r, i) =>
      isRest(r, i) ? null : 30 + 200 * noise(r * 5 + i),
    ),
    timeBars: overTime('timeBars', { name: 'TSS', unit: 'TSS' }, days.filter((_, i) => i % 7 === 0), 'week', (r, i) =>
      i === 8 ? null : 300 + 500 * noise(r * 5 + i),
    ),
    empty: overTime('line', { name: 'Sleep', unit: 'h' }, days, 'day', () => null),
  }
}
