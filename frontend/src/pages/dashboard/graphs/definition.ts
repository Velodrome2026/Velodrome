import type { Graph, MetricInfo, SeriesRequest } from '../../../api'
import type { PeriodType } from '../periodTypes'

/** What the server stores of a graph (docs/api-contract.md). */
export type GraphDefinition = Graph['definition']
export type GraphType = GraphDefinition['type']
export type Summary = SeriesRequest['day_summary']
/** Top 3 is only for totals: the three best days instead of one value. */
export type TotalSummary = Summary | 'top3'

// The limits are the server's (api/saved_items.py).
export const MAX_METRICS = 4
export const MAX_COMPARED = 4
export const DEFAULT_THRESHOLD = 20

export const GRAPH_TYPES: { value: GraphType; label: string }[] = [
  { value: 'line', label: 'Line' },
  { value: 'bar_total', label: 'Bar total' },
  { value: 'bar_time', label: 'Bar time' },
  { value: 'scatter', label: 'Scatter' },
]

export const SUMMARY_NAMES: Record<TotalSummary, string> = {
  sum: 'Sum',
  mean: 'Average',
  max: 'Maximum',
  min: 'Minimum',
  count: 'Count',
  top3: 'Top 3',
}
const SUMMARIES: Summary[] = ['sum', 'mean', 'max', 'min', 'count']

// --- What is being filled in. The choices stay as they were made; what they come to is worked out from them.

export type SeriesForm = { id: number; metric: string; summary: TotalSummary; band: boolean }
export type CompareForm = { id: number; amount: string; unit: PeriodType }

export type GraphForm = {
  type: GraphType
  series: SeriesForm[]
  granularity: PeriodType
  granularityConfigurable: boolean
  /** null: not chosen, so it follows the summary of the first metric. */
  periodSummary: Summary | null
  compare: CompareForm[]
  threshold: number
  thresholdConfigurable: boolean
}

export const newSeries = (id: number): SeriesForm => ({ id, metric: '', summary: 'mean', band: false })

export const EMPTY_FORM: GraphForm = {
  type: 'line',
  series: [newSeries(0)],
  granularity: 'day',
  granularityConfigurable: false,
  periodSummary: null,
  compare: [],
  threshold: DEFAULT_THRESHOLD,
  thresholdConfigurable: false,
}

export const allowsManyMetrics = (type: GraphType) => type === 'line' || type === 'bar_total'

/** The metrics of the form that count for its type. The others come back with another type. */
export const usedSeries = ({ type, series }: GraphForm) => (allowsManyMetrics(type) ? series : series.slice(0, 1))

/** The nine questionnaire metrics: the server can't answer them yet (#40). */
export const isAvailable = (metric: MetricInfo) => metric.group !== 'wellness'

const infoOf = (metrics: MetricInfo[], key: string) => metrics.find((metric) => metric.key === key)

/** The summary types to choose from. They come from the server: watts, for example, have no sum. */
export function summariesFor(type: GraphType, series: SeriesForm, metrics: MetricInfo[]): TotalSummary[] {
  const metric = infoOf(metrics, series.metric)
  if (!metric) return ['mean']
  return type === 'bar_total' ? [...metric.summaries, 'top3'] : metric.summaries
}

/** The chosen summary type, or one that is allowed when the metric or the graph's type doesn't have it. */
export function summaryOf(type: GraphType, series: SeriesForm, metrics: MetricInfo[]): TotalSummary {
  const allowed = summariesFor(type, series, metrics)
  if (allowed.includes(series.summary)) return series.summary
  return series.summary === 'top3' && allowed.includes('max') ? 'max' : 'mean'
}

type Filled = { metric: MetricInfo; summary: TotalSummary; band: boolean }

const filledSeries = (form: GraphForm, metrics: MetricInfo[]): Filled[] =>
  usedSeries(form).flatMap((series) => {
    const metric = infoOf(metrics, series.metric)
    return metric && isAvailable(metric) ? [{ metric, summary: summaryOf(form.type, series, metrics), band: series.band }] : []
  })

/** Counted rides always add up, and values do when the server offers their sum. */
export const addsUp = (metric: MetricInfo | undefined, daySummary: TotalSummary) =>
  daySummary === 'count' || metric?.summaries.includes('sum') === true

/** How the server combines days when nothing else is asked for. */
export const defaultPeriodSummary = (daySummary: Summary): Summary => (daySummary === 'count' ? 'sum' : daySummary)

/** A day is one value, so there is nothing to combine unless the user can switch to weeks. */
export const hasPeriodSummary = ({ type, granularity, granularityConfigurable }: GraphForm) =>
  type !== 'bar_total' && (granularity !== 'day' || granularityConfigurable)

/** How days can be combined. `sum` only when one of the metrics adds up, as the server requires. */
export function periodSummariesFor(form: GraphForm, metrics: MetricInfo[]): Summary[] {
  const canSum = filledSeries(form, metrics).some(({ metric, summary }) => addsUp(metric, summary))
  return SUMMARIES.filter((summary) => summary !== 'sum' || canSum)
}

export function periodSummaryOf(form: GraphForm, metrics: MetricInfo[]): Summary {
  const { periodSummary } = form
  if (periodSummary && hasPeriodSummary(form) && periodSummariesFor(form, metrics).includes(periodSummary)) return periodSummary
  const [first] = filledSeries(form, metrics)
  return first && first.summary !== 'top3' ? defaultPeriodSummary(first.summary) : 'mean'
}

/** A range from the lowest to the highest ride says nothing about a sum or a number of days. */
export const bandFits = (daySummary: Summary, periodSummary: Summary) =>
  daySummary === 'mean' && periodSummary !== 'sum' && periodSummary !== 'count'

/** "Add range" is offered only for the average of one metric. */
export function canHaveBand(form: GraphForm, series: SeriesForm, metrics: MetricInfo[]): boolean {
  if (form.type !== 'line' || form.series.length > 1 || !series.metric) return false
  const summary = summaryOf(form.type, series, metrics)
  return summary !== 'top3' && bandFits(summary, periodSummaryOf(form, metrics))
}

/** Compared periods are lines, and so are metrics: one graph has only one of the two. */
export const canCompare = ({ type, series }: Pick<GraphForm, 'type' | 'series'>) => type === 'line' && series.length === 1
export const canAddMetric = ({ type, series, compare }: GraphForm) =>
  allowsManyMetrics(type) && series.length < MAX_METRICS && !(canCompare({ type, series }) && compare.length > 0)

const isAmount = (amount: string) => /^\d+$/.test(amount) && Number(amount) >= 1 && Number(amount) <= 100

/**
 * The same for periods that go back to the same dates whatever dates are chosen: 12 months and 1 year, 7 days and
 * 1 week. 30 days and 1 month are the same only for some dates, so those are different.
 */
function spanOf({ amount, unit }: CompareForm): string {
  const count = Number(amount)
  return { day: `${count} days`, week: `${count * 7} days`, month: `${count} months`, year: `${count * 12} months` }[unit]
}

/** The place in the list of an earlier line with the same period, or -1. */
export function repeats(compare: CompareForm[], line: CompareForm): number {
  if (!isAmount(line.amount)) return -1
  const first = compare.findIndex((other) => isAmount(other.amount) && spanOf(other) === spanOf(line))
  return first < compare.indexOf(line) ? first : -1
}

/** A line for the first year back that isn't compared yet. */
export function newCompare(compare: CompareForm[], id: number): CompareForm {
  const used = compare.map(spanOf)
  let line: CompareForm
  let years = 0
  do line = { id, amount: String(++years), unit: 'year' }
  while (used.includes(spanOf(line)))
  return line
}

/**
 * What would be saved now. Lines of the form that aren't filled in yet, or that repeat a period, are left out, so the
 * preview can already show the others. null: there is no metric at all.
 */
export function toDefinition(form: GraphForm, metrics: MetricInfo[]): GraphDefinition | null {
  const filled = filledSeries(form, metrics)
  if (filled.length === 0) return null
  if (form.type === 'bar_total') {
    return { type: 'bar_total', series: filled.map(({ metric, summary }) => ({ metric: metric.key, summary })) }
  }
  const time = {
    granularity: form.granularity,
    period_summary: periodSummaryOf(form, metrics),
    granularity_configurable: form.granularityConfigurable,
  }
  // summaryOf() gives Top 3 only for totals.
  const series = filled.map(({ metric, summary }) => ({ metric: metric.key, day_summary: summary as Summary }))
  if (form.type === 'bar_time') return { type: 'bar_time', series: series[0], ...time }
  if (form.type === 'scatter') {
    const { threshold, thresholdConfigurable } = form
    return {
      type: 'scatter',
      series: series[0],
      ...time,
      threshold_pct: threshold,
      threshold_configurable: thresholdConfigurable,
    }
  }
  const hasBand = canHaveBand(form, form.series[0], metrics)
  return {
    type: 'line',
    series: series.map((s, i) => ({ ...s, band: hasBand && filled[i].band })),
    ...time,
    compare: canCompare(form)
      ? form.compare
          .filter((line) => isAmount(line.amount) && repeats(form.compare, line) === -1)
          .map(({ amount, unit }) => ({ amount: Number(amount), unit }))
      : [],
  }
}
