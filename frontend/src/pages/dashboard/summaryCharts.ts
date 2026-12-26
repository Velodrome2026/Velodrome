import type { Benchmark, Granularity, SeriesRequest, SummaryResult } from '../../api'
import type { ChartData, Level, Metric } from '../../charts/chartData'
import { PERCENTILES, POWER_DURATIONS } from '../../lib/power'
import type { ChartId } from './charts'
import type { PeriodType } from './periodTypes'

export type PowerUnit = 'W' | 'W/kg'

export const POWER_UNITS: { value: PowerUnit; label: string }[] = [
  { value: 'W/kg', label: 'Relative (W/kg)' },
  { value: 'W', label: 'Absolute (W)' },
]

type SummarySeries = Metric & {
  request: SeriesRequest
  /** Shown only when this unit is chosen. Both are loaded, so switching asks for nothing. */
  powerUnit?: PowerUnit
}

/** A ready-made chart that is drawn from POST /api/summary. */
export type SummaryChartDefinition = {
  subtitle: string
  /**
   * A line shows one series over time, and a second one as dots in a row under it.
   * Bars and a radar show one value per series, for the whole range.
   */
  kind: 'line' | 'bars' | 'radar'
  granularity: Granularity
  series: SummarySeries[]
}

const ask = (
  metric: SeriesRequest['metric'],
  day_summary: SeriesRequest['day_summary'],
  band = false,
): SeriesRequest => ({ metric, day_summary, band, top: 0 })

type PowerDuration = Benchmark['duration']

/** The best power of a duration, in both units. */
export const bestPower = (duration: PowerDuration, name: string): SummarySeries[] => [
  { name, unit: 'W', powerUnit: 'W', request: ask(`power_${duration}_w`, 'max') },
  { name, unit: 'W/kg', powerUnit: 'W/kg', request: ask(`power_${duration}_wkg`, 'max') },
]

/** The team radar. Both units are loaded, so switching asks for nothing. */
export const POWER_RADAR: SummaryChartDefinition = {
  subtitle: 'Best of the whole range, against the benchmark levels',
  kind: 'radar',
  granularity: 'range',
  series: POWER_DURATIONS.flatMap(([duration, name]) => bestPower(duration, name)),
}

/** The radar of one rider, with a line for each of these. It starts with months. */
export const RIDER_RADAR_PERIOD: PeriodType = 'month'
export const riderRadarSubtitle = (period: PeriodType) => `Best of each ${period}, against the benchmark levels`

/** The benchmark levels behind a radar, lowest first. */
export function toLevels(benchmarks: Benchmark[], unit: PowerUnit): Level[] {
  const rows = POWER_DURATIONS.map(([duration]) => benchmarks.find((b) => b.duration === duration && b.unit === unit)!)
  return PERCENTILES.map((p) => ({ name: `${p}th`, values: rows.map((row) => row[`p${p}`]) }))
}

const dailyPower = (duration: PowerDuration, name: string): SummaryChartDefinition => ({
  subtitle: 'Best of each day',
  kind: 'line',
  granularity: 'day',
  series: [
    ...bestPower(duration, name),
    // The weight that W/kg is worked out with, so it explains the line. Not the weigh-ins (`weight_kg`).
    { name: 'Weight', unit: 'kg', powerUnit: 'W/kg', request: ask('ride_weight_kg', 'mean') },
  ],
})

/** What each chart asks for (docs/api-contract.md). Charts that aren't here are not ready yet. */
export const SUMMARY_CHARTS: Partial<Record<ChartId, SummaryChartDefinition>> = {
  // The old app's rule: the distance is a total, climb and TSS are not (docs/acceptance-checklist.md, 6.1).
  'trainings-total': {
    subtitle: 'Total distance · highest single ride for climb and TSS',
    kind: 'bars',
    granularity: 'range',
    series: [
      { name: 'Distance', unit: 'km', request: ask('distance_km', 'sum') },
      { name: 'Climb', unit: 'm', request: ask('elevation_gain_m', 'max') },
      { name: 'TSS', unit: 'TSS', request: ask('tss', 'max') },
    ],
  },
  'average-ride-temperature': {
    subtitle: 'Daily average, with the lowest and highest · °C',
    kind: 'line',
    granularity: 'day',
    series: [{ name: 'Temperature', unit: '°C', request: ask('temperature_c', 'mean', true) }],
  },
  'climb-trend': {
    subtitle: 'Daily climb · m',
    kind: 'line',
    granularity: 'day',
    series: [{ name: 'Climb', unit: 'm', request: ask('elevation_gain_m', 'sum') }],
  },
  'distance-trend': {
    subtitle: 'Daily distance · km',
    kind: 'line',
    granularity: 'day',
    series: [{ name: 'Distance', unit: 'km', request: ask('distance_km', 'sum') }],
  },
  'tss-weekly-average': {
    subtitle: 'Average of the days with a ride, per week · TSS',
    kind: 'line',
    granularity: 'week',
    series: [{ name: 'TSS', unit: 'TSS', request: ask('tss', 'mean') }],
  },
  'best-powers': {
    subtitle: 'Best of the whole range',
    kind: 'bars',
    granularity: 'range',
    series: [
      ...bestPower('5s', '5 s'),
      ...bestPower('1min', '1 min'),
      ...bestPower('5min', '5 min'),
      ...bestPower('20min', '20 min'),
    ],
  },
  'power-5s': dailyPower('5s', '5 s'),
  'power-1min': dailyPower('1min', '1 min'),
  'power-5min': dailyPower('5min', '5 min'),
  'power-20min': dailyPower('20min', '20 min'),
}

export const hasPowerUnit = ({ series }: SummaryChartDefinition) => series.some((s) => s.powerUnit)

/** The part of the answer that is shown with this unit. Its series are numbered again, from 0. */
export function toChartData(
  { kind, granularity, series }: SummaryChartDefinition,
  { periods, results }: SummaryResult,
  unit: PowerUnit,
): ChartData {
  const shown = series.filter((s) => !s.powerUnit || s.powerUnit === unit)
  const summary = {
    periods,
    results: results.flatMap((r) => {
      const position = shown.indexOf(series[r.series])
      return position === -1 ? [] : [{ ...r, series: position }]
    }),
  }
  if (kind !== 'line') return { kind, summary, metrics: shown }
  return { kind, summary, granularity, metric: shown[0], dots: shown[1], joinsShortGaps: granularity === 'day' }
}
