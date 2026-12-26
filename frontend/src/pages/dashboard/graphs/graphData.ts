import type { DateRange, Granularity, MetricInfo, SeriesRequest, SummaryResult } from '../../../api'
import { withUnit, type ChartData, type ChartLine, type Metric } from '../../../charts/chartData'
import { datesText } from '../../../charts/export/table'
import { earlierRange } from '../../../lib/dates'
import type { ChartRider } from '../../../riders/riders'
import { lookOf } from '../periodLines'
import type { PeriodType } from '../periodTypes'
import { addsUp, bandFits, defaultPeriodSummary, SUMMARY_NAMES, type GraphDefinition, type Summary, type TotalSummary } from './definition'

export const KINDS = { line: 'line', bar_total: 'bars', bar_time: 'timeBars', scatter: 'scatter' } as const

/** What the user can change in the chart's settings, or as it was saved. */
export type GraphView = { granularity: PeriodType; threshold: number }

type SeriesResult = SummaryResult['results'][number]
type TimeDefinition = Exclude<GraphDefinition, { type: 'bar_total' }>
type TimeSeries = { metric: SeriesRequest['metric']; day_summary: Summary; band?: boolean }

const seriesOf = (definition: TimeDefinition): TimeSeries[] =>
  definition.type === 'line' ? definition.series : [definition.series]

const isCompared = (definition: GraphDefinition) => definition.type === 'line' && definition.compare.length > 0
const hasManyMetrics = (definition: GraphDefinition) => definition.type === 'line' && definition.series.length > 1

/** These charts are about one rider, chosen in their settings. */
export const isAboutOneRider = (definition: GraphDefinition) =>
  definition.type === 'bar_time' || isCompared(definition) || hasManyMetrics(definition)

/** What the lines and the legend stand for. */
export const linesAre = (definition: GraphDefinition) =>
  isCompared(definition) ? 'Periods' : hasManyMetrics(definition) ? 'Metrics' : 'Riders'

// --- What is asked for

/**
 * How the days of one metric become a period. The metrics of a graph share one choice. When that is `sum`, a metric
 * that doesn't add up keeps its own summary: a week's intensity factors make no sum.
 */
export function periodSummaryFor(series: TimeSeries, chosen: Summary, granularity: PeriodType, metrics: MetricInfo[]): Summary {
  const isMeaningless = chosen === 'sum' && !addsUp(infoOf(metrics, series.metric), series.day_summary)
  return granularity === 'day' || isMeaningless ? defaultPeriodSummary(series.day_summary) : chosen
}

/** The lowest and highest ride are asked for, and drawn, only where they mean something. */
export function hasBand(series: TimeSeries, chosen: Summary, granularity: PeriodType, metrics: MetricInfo[]): boolean {
  return series.band === true && bandFits(series.day_summary, periodSummaryFor(series, chosen, granularity, metrics))
}

export function graphRequest(
  definition: GraphDefinition,
  period: PeriodType,
  metrics: MetricInfo[],
): { granularity: Granularity; series: SeriesRequest[] } {
  if (definition.type === 'bar_total') {
    return {
      granularity: 'range',
      series: definition.series.map(({ metric, summary }) =>
        summary === 'top3'
          ? { metric, day_summary: 'max', band: false, top: 3 }
          : { metric, day_summary: summary, band: false, top: 0 },
      ),
    }
  }
  return {
    granularity: period,
    series: seriesOf(definition).map((series) => {
      const { metric, day_summary } = series
      const chosen = definition.period_summary
      const period_summary = periodSummaryFor(series, chosen, period, metrics)
      return { metric, day_summary, period_summary, band: hasBand(series, chosen, period, metrics), top: 0 }
    }),
  }
}

/** The chosen dates, and before them each range to compare with. */
export const graphRanges = (definition: GraphDefinition, dates: DateRange): DateRange[] => [
  dates,
  ...(definition.type === 'line' ? definition.compare.map(({ amount, unit }) => earlierRange(dates, amount, unit)) : []),
]

// --- Names

const infoOf = (metrics: MetricInfo[], key: string) => metrics.find((metric) => metric.key === key)
const nameOf = (metrics: MetricInfo[], key: string) => infoOf(metrics, key)?.name ?? key
const summaryName = (summary: TotalSummary) => SUMMARY_NAMES[summary].toLowerCase()

/** A count has a unit of its own, not the one of its metric. */
function unitOf(metrics: MetricInfo[], key: string, daySummary: Summary, periodSummary?: Summary): string {
  if (periodSummary === 'count') return 'days'
  if (daySummary === 'count') return key === 'weight_kg' ? 'weigh-ins' : 'rides'
  return infoOf(metrics, key)?.unit ?? ''
}

/** Best power has the same name in W and in W/kg. Beside each other, their names say the unit. */
const distinct = (metrics: Metric[]): Metric[] =>
  metrics.map((metric) => {
    const isShared = metrics.some(({ name, unit }) => name === metric.name && unit !== metric.unit)
    return isShared ? { ...metric, name: withUnit(metric.name, metric.unit) } : metric
  })

function timeMetrics(definition: TimeDefinition, period: PeriodType, metrics: MetricInfo[]): Metric[] {
  const all = seriesOf(definition).map((series) => ({
    name: `${nameOf(metrics, series.metric)} (${summaryName(series.day_summary)})`,
    unit: unitOf(
      metrics,
      series.metric,
      series.day_summary,
      periodSummaryFor(series, definition.period_summary, period, metrics),
    ),
  }))
  return distinct(all)
}

/** "2 weeks earlier" */
export const earlierName = ({ amount, unit }: { amount: number; unit: PeriodType }) =>
  `${amount} ${unit}${amount === 1 ? '' : 's'} earlier`

function periodNames(definition: GraphDefinition): string[] {
  const compared = definition.type === 'line' ? definition.compare : []
  return ['Chosen dates', ...compared.map(earlierName)]
}

/**
 * The lines of the chart and its legend. They are known before the answers are, so what is off in the legend stays off
 * while others load. `riders` is one rider when the graph is about one.
 */
export function graphLines(
  definition: GraphDefinition,
  period: PeriodType,
  metrics: MetricInfo[],
  riders: ChartRider[],
): ChartLine[] {
  const line = (name: string, i: number): ChartLine => ({ riderId: i, name, ...lookOf(i) })
  if (definition.type !== 'line') return riders
  if (isCompared(definition)) return periodNames(definition).map(line)
  return hasManyMetrics(definition) ? timeMetrics(definition, period, metrics).map((m, i) => line(m.name, i)) : riders
}

/** What the values are, under the title of the chart. */
export function graphSubtitle(definition: GraphDefinition, period: PeriodType, metrics: MetricInfo[]): string {
  if (definition.type === 'bar_total') {
    const units = definition.series.map(({ metric, summary }) => unitOf(metrics, metric, summary === 'top3' ? 'max' : summary))
    // Different units are in the names under the bars.
    return ['Whole range', units.every((unit) => unit === units[0]) && units[0]].filter(Boolean).join(' · ')
  }
  const per = period === 'day' ? '' : `per ${period}, ${summaryName(definition.period_summary)} of the days`
  if (hasManyMetrics(definition)) return per ? `Values ${per}` : 'Values per day'
  const [series] = seriesOf(definition)
  const [{ unit }] = timeMetrics(definition, period, metrics)
  const value = `${nameOf(metrics, series.metric)}, ${summaryName(series.day_summary)} per day`
  return [value, per, unit].filter(Boolean).join(' · ')
}

/** What a reader has to know about the values, in the card and in the files. */
export function graphNotes(
  definition: GraphDefinition,
  { granularity, threshold }: GraphView,
  ranges: DateRange[],
  metrics: MetricInfo[],
): string[] {
  if (definition.type === 'bar_total') return []
  const names = periodNames(definition)
  const notes = ranges.slice(1).map((range, i) => `${names[i + 1]}: ${datesText(range)}`)
  if (definition.type === 'scatter' && threshold < 100) {
    notes.push(
      threshold === 0
        ? "Only each rider's highest value is shown"
        : `Only values in the highest ${threshold}% of each rider's range are shown`,
    )
  }
  const unsummed = seriesOf(definition).filter((s) => !addsUp(infoOf(metrics, s.metric), s.day_summary))
  if (granularity !== 'day' && definition.period_summary === 'sum' && unsummed.length > 0) {
    const kept = unsummed.map((s) => `${nameOf(metrics, s.metric)} (${summaryName(s.day_summary)} instead)`)
    notes.push(`Not summed, because the values don't add up: ${kept.join(', ')}`)
  }
  return [...new Set(notes)] // a saved graph can hold the same period twice
}

// --- What is drawn

/**
 * Leaves out the values below the cut-off: the highest value minus this share of the way down to the lowest. So 0 keeps
 * only the highest value, and 100 keeps everything.
 */
export function keepHighest(values: (number | null)[], threshold: number): (number | null)[] {
  const present = values.filter((v) => v !== null)
  if (present.length === 0 || threshold >= 100) return values
  const highest = Math.max(...present)
  const cutOff = highest - ((highest - Math.min(...present)) * threshold) / 100
  return values.map((v) => (v !== null && v >= cutOff ? v : null))
}

/** Turns the answers, one for each of `ranges` (`graphRanges`), into what a card draws, with the lines of `graphLines`. */
export function buildGraph(
  definition: GraphDefinition,
  { granularity, threshold }: GraphView,
  metrics: MetricInfo[],
  summaries: SummaryResult[],
  riders: ChartRider[],
  ranges: DateRange[],
): ChartData {
  const [summary] = summaries
  if (definition.type === 'bar_total') return totalBars(definition.series, metrics, summary)

  const kind = KINDS[definition.type]
  const all = timeMetrics(definition, granularity, metrics)
  const base = { kind, granularity, metric: all[0] }
  const own = (answer: SummaryResult) => answer.results.filter((r) => r.rider_id === riders[0].riderId)

  if (isCompared(definition)) {
    const results = summaries.flatMap((answer, i) => own(answer).map((r) => ({ ...r, rider_id: i })))
    return {
      ...base,
      summary: { ...summary, results },
      linePeriods: summaries.map((s) => s.periods),
      lineEnds: ranges.map((r) => r.end),
    }
  }
  if (hasManyMetrics(definition)) {
    const results = own(summary).map((r) => ({ ...r, rider_id: r.series, series: 0 }))
    return { ...base, summary: { ...summary, results }, lineMetrics: all }
  }
  if (definition.type === 'scatter' && threshold < 100) {
    const results = summary.results.map((r) => ({ ...r, values: keepHighest(r.values, threshold) }))
    return { ...base, summary: { ...summary, results }, isFiltered: true }
  }
  return { ...base, summary }
}

const PLACES = [
  { name: 'best', label: '1st' },
  { name: '2nd best', label: '2nd' },
  { name: '3rd best', label: '3rd' },
]
/** Under a bar there is little room. */
const SHORT_SUMMARIES: Record<Summary, string> = { sum: 'sum', mean: 'avg', max: 'max', min: 'min', count: 'count' }

/** `series` is the metric's number in the request. */
type Bar = { series: number; metric: Metric; valueOf: (result: SeriesResult) => Partial<SeriesResult> }

/** A bar for each metric, or three for one with its best days. */
function totalBars(
  series: Extract<GraphDefinition, { type: 'bar_total' }>['series'],
  metrics: MetricInfo[],
  { periods, results }: SummaryResult,
): ChartData {
  const bars = series.flatMap(({ metric, summary }, i): Bar[] => {
    const name = nameOf(metrics, metric)
    const label = name.replace(/ \(.*\)$/, '') // "Weight (weigh-ins)"
    if (summary !== 'top3') {
      const unit = unitOf(metrics, metric, summary)
      return [
        {
          series: i,
          metric: { name: `${name} (${summaryName(summary)})`, label: `${label} ${SHORT_SUMMARIES[summary]}`, unit },
          valueOf: ({ values }) => ({ values }),
        },
      ]
    }
    return PLACES.map((place, n) => ({
      series: i,
      metric: {
        name: `${name}, ${place.name}`,
        label: `${label} ${place.label}`,
        unit: unitOf(metrics, metric, 'max'),
        scale: i,
      },
      valueOf: ({ top }) => {
        const day = top?.[n]
        return { values: [day?.value ?? null], top: day ? [day] : [] }
      },
    }))
  })
  return {
    kind: 'bars',
    metrics: distinct(bars.map((bar) => bar.metric)),
    summary: {
      periods,
      results: bars.flatMap((bar, i) =>
        results.filter((r) => r.series === bar.series).map((r) => ({ ...r, top: null, ...bar.valueOf(r), series: i })),
      ),
    },
  }
}
