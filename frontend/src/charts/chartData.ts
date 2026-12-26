import type { Granularity, SummaryResult } from '../api'
import type { ChartRider } from '../riders/riders'

/** The first day of a period. */
export type Period = { day: string; granularity: Granularity }

/**
 * A line in a chart and its legend, or a row in its table: a rider, or something of one rider: a period
 * (`toPeriodLines`), a metric or a compared range. Then `riderId` is its number in the data, and `name` is its name.
 */
export type ChartLine = ChartRider & {
  period?: Period
  /** The number of its dashes, 0 to 3. Without it they follow `shape`. */
  dash?: number
}

export type Metric = {
  /** It can end with its unit, when another metric in the chart has the same name: "Best power 5 s (maximum) [W]". */
  name: string
  unit: string
  /** A shorter name, for under a bar. The unit can come after it. */
  label?: string
  /** Bars with the same number are drawn on one scale, such as a rider's three best days. Others have one each. */
  scale?: number
}

/** A benchmark level, such as "75th": one value per metric. */
export type Level = { name: string; values: number[] }

/**
 * What a card draws, straight from POST /api/summary.
 * line, scatter, timeBars: one metric over time, the first series. A line can have `dots`: the second series, in a row
 * of its own under the line, because its unit is another one.
 * bars, radar: one value per rider and metric. The request had granularity `range` and a series per metric. A bar that
 * is one of the best days has that day as the only one in `top`.
 * A radar can have `levels`, lowest first: shaded areas behind the riders.
 */
export type ChartData =
  | {
      kind: 'line' | 'scatter' | 'timeBars'
      summary: SummaryResult
      granularity: Granularity
      metric: Metric
      dots?: Metric
      /** When the lines are metrics of one rider: the metric of each, by its number. Each has an axis of its own. */
      lineMetrics?: Metric[]
      /** When the lines are compared ranges: the periods of each, by its number. They are matched by their place. */
      linePeriods?: string[][]
      /** The last day of each compared range. With `linePeriods`. */
      lineEnds?: string[]
      /** Points were left out on purpose, so a period without one isn't said to have no data. */
      isFiltered?: boolean
      /** For a line of days: straight lines, and a thin one across a short gap. The missing days stay null. */
      joinsShortGaps?: boolean
    }
  | { kind: 'bars'; summary: SummaryResult; metrics: Metric[] }
  | { kind: 'radar'; summary: SummaryResult; metrics: Metric[]; levels?: Level[] }

export type TimeData = Extract<ChartData, { granularity: Granularity }>
export type TotalsData = Extract<ChartData, { kind: 'bars' | 'radar' }>

export const isTimeKind = (kind: ChartData['kind']) => kind === 'line' || kind === 'scatter' || kind === 'timeBars'
export const isTimeData = (data: ChartData): data is TimeData => isTimeKind(data.kind)

/** What the values of a line are. */
export const metricOf = ({ metric, lineMetrics }: TimeData, id: number): Metric => lineMetrics?.[id] ?? metric

const endsWithUnit = ({ name, unit }: Metric) => unit !== '' && name.endsWith(`[${unit}]`)

/** "Distance [km]". A name that already says its unit stays as it is. */
export const withUnit = (name: string, unit: string): string =>
  unit && unit !== name && !endsWithUnit({ name, unit }) ? `${name} [${unit}]` : name

/** The unit to write after a value that stands beside the metric's name. */
export const unitBeside = (metric: Metric): string => (endsWithUnit(metric) ? '' : metric.unit)

/** How many places the time axis has. A compared range can have a period more than the chosen one. */
export const placesOf = ({ summary, linePeriods }: TimeData): number =>
  Math.max(summary.periods.length, ...(linePeriods ?? []).map((periods) => periods.length))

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
export function timeSeries(data: TimeData, riderId: number) {
  const result = resultOf(data.summary, riderId, 0)
  const missing = Array.from({ length: placesOf(data) }, () => null)
  return { values: result?.values ?? missing, low: result?.low ?? null, high: result?.high ?? null }
}

/** A rider's value per period for the row of dots. */
export const dotSeries = ({ summary }: TimeData, riderId: number): (number | null)[] =>
  resultOf(summary, riderId, 1)?.values ?? summary.periods.map(() => null)

/** A rider's value for each metric. */
export const totals = ({ summary, metrics }: TotalsData, riderId: number): (number | null)[] =>
  metrics.map((_, i) => resultOf(summary, riderId, i)?.values[0] ?? null)

/** For each metric that is one of a rider's best days: that day. */
export const bestDays = ({ summary, metrics }: TotalsData, riderId: number): (string | null)[] =>
  metrics.map((_, i) => resultOf(summary, riderId, i)?.top?.[0]?.day ?? null)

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
  return `avg ${formatValue(average(timeSeries(data, riderId).values)!, unitBeside(metricOf(data, riderId)))}`
}

/** "5,092 km", "21.4 °C", "0.85". Small values keep more decimals. */
export function formatValue(value: number, unit = ''): string {
  const size = Math.abs(value)
  const maximumFractionDigits = size >= 1000 ? 0 : size >= 10 ? 1 : 2
  const number = value.toLocaleString('en-US', { maximumFractionDigits })
  return unit ? `${number} ${unit}` : number
}
