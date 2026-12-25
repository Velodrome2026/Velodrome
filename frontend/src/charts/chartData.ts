import type { Granularity, SummaryResult } from '../api'
import type { ChartRider } from '../riders/riders'

/** The first day of a period. */
export type Period = { day: string; granularity: Granularity }

/**
 * A line in a chart and its legend, or a row in its table: a rider, or a period of one rider (`toPeriodLines`).
 * For a period, `riderId` is its number in the data, and `name` is the period's name.
 */
export type ChartLine = ChartRider & {
  period?: Period
  /** The number of its dashes in a radar, 0 to 3. Without it they follow `shape`. */
  dash?: number
}

export type Metric = { name: string; unit: string }

/** A benchmark level, such as "75th": one value per metric. */
export type Level = { name: string; values: number[] }

/**
 * What a card draws, straight from POST /api/summary.
 * line, scatter: one metric over time, the first series. A line can have `dots`: the second series, in a row of its
 * own under the line, because its unit is another one.
 * bars, radar: one value per rider and metric. The request had granularity `range` and a series per metric.
 * A radar can have `levels`, lowest first: shaded areas behind the riders.
 */
export type ChartData =
  | { kind: 'line' | 'scatter'; summary: SummaryResult; granularity: Granularity; metric: Metric; dots?: Metric }
  | { kind: 'bars'; summary: SummaryResult; metrics: Metric[] }
  | { kind: 'radar'; summary: SummaryResult; metrics: Metric[]; levels?: Level[] }

export type TimeData = Extract<ChartData, { kind: 'line' | 'scatter' }>
export type TotalsData = Extract<ChartData, { kind: 'bars' | 'radar' }>

export const isTimeData = (data: ChartData): data is TimeData => data.kind === 'line' || data.kind === 'scatter'

type SeriesResult = SummaryResult['results'][number]

/** The results of each rider, by series. A year of days has thousands, too many to search for every value. */
const indexes = new WeakMap<SummaryResult, Map<number, SeriesResult[]>>()

function resultsOf(summary: SummaryResult, riderId: number): SeriesResult[] | undefined {
  let index = indexes.get(summary)
  if (!index) {
    index = new Map()
    for (const result of summary.results) {
      const own = index.get(result.rider_id) ?? []
      own[result.series] = result
      index.set(result.rider_id, own)
    }
    indexes.set(summary, index)
  }
  return index.get(riderId)
}

const resultOf = (summary: SummaryResult, riderId: number, series: number): SeriesResult | undefined =>
  resultsOf(summary, riderId)?.[series]

/** A rider's value, low and high per period. A rider who isn't in the answer has no data. */
export function timeSeries({ summary }: TimeData, riderId: number) {
  const result = resultOf(summary, riderId, 0)
  const missing = summary.periods.map(() => null)
  return { values: result?.values ?? missing, low: result?.low ?? null, high: result?.high ?? null }
}

/** A rider's value per period for the row of dots. */
export const dotSeries = ({ summary }: TimeData, riderId: number): (number | null)[] =>
  resultOf(summary, riderId, 1)?.values ?? summary.periods.map(() => null)

/** A rider's value for each metric. */
export const totals = ({ summary, metrics }: TotalsData, riderId: number): (number | null)[] =>
  metrics.map((_, i) => resultOf(summary, riderId, i)?.values[0] ?? null)

/** False while a rider who was just selected is not in the answer yet. */
export const isLoaded = ({ summary }: ChartData, riderId: number) => resultsOf(summary, riderId) !== undefined

export function hasData(data: ChartData, riderId: number): boolean {
  const values = isTimeData(data) ? timeSeries(data, riderId).values : totals(data, riderId)
  return values.some((v) => v !== null)
}

/** The mean of the periods that have a value. null when none has. */
export function average(values: (number | null)[]): number | null {
  const present = values.filter((v) => v !== null)
  return present.length === 0 ? null : present.reduce((sum, v) => sum + v, 0) / present.length
}

/** The ids that are off in the legend, after a click on one: out of the list when it was there, else into it. */
export const toggled = (ids: number[], id: number) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id])

/** Beside a rider's name in a legend: that they are loading or have no data, or the value of their average line. */
export function legendNote(data: ChartData, riderId: number, showAverage: boolean): string | null {
  if (!isLoaded(data, riderId)) return 'Loading'
  if (!hasData(data, riderId)) return 'No data'
  if (!showAverage || !isTimeData(data)) return null
  return `avg ${formatValue(average(timeSeries(data, riderId).values)!, data.metric.unit)}`
}

/** "5,092 km", "21.4 °C", "0.85". Small values keep more decimals. */
export function formatValue(value: number, unit = ''): string {
  const size = Math.abs(value)
  const maximumFractionDigits = size >= 1000 ? 0 : size >= 10 ? 1 : 2
  const number = value.toLocaleString('en-US', { maximumFractionDigits })
  return unit ? `${number} ${unit}` : number
}
