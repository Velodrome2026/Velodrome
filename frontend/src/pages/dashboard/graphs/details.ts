import type { MetricInfo } from '../../../api'
import type { ChartId } from '../charts'
import { PERIOD_TYPES, type PeriodType } from '../periodTypes'
import {
  hasPowerUnit,
  POWER_RADAR,
  RIDER_RADAR_PERIOD,
  riderRadarSubtitle,
  SUMMARY_CHARTS,
  type SummaryChartDefinition,
} from '../summaryCharts'
import {
  defaultPeriodSummary,
  GRAPH_TYPES,
  hasPeriodSummary,
  metricLabel,
  SUMMARY_NAMES,
  type GraphDefinition,
  type TotalSummary,
} from './definition'
import { earlierName, hasBand, isAboutOneRider, periodSummaryFor } from './graphData'

/** One line of a graph's details. */
export type Detail = { label: string; values: string[] }

const detail = (label: string, ...values: string[]): Detail => ({ label, values })
const labelOf = <T>(options: { value: T; label: string }[], value: T) => options.find((o) => o.value === value)!.label
const summed = (name: string, summary: TotalSummary) => `${name}: ${SUMMARY_NAMES[summary]}`
const configurable = (...names: (string | false)[]) => {
  const used = names.filter((name) => name !== false)
  return used.length > 0 ? [detail('Configurable', ...used)] : []
}

/** What a user's own graph shows, in words. */
export function graphDetails(definition: GraphDefinition, metrics: MetricInfo[]): Detail[] {
  const type = detail('Type', labelOf(GRAPH_TYPES, definition.type))
  const nameOf = (key: string) => {
    const metric = metrics.find((m) => m.key === key)
    return metric ? metricLabel(metric) : key
  }
  if (definition.type === 'bar_total') {
    return [type, detail('Metrics', ...definition.series.map((s) => summed(nameOf(s.metric), s.summary)))]
  }
  const { granularity, granularity_configurable: granularityConfigurable } = definition
  const series = definition.type === 'line' ? definition.series : [definition.series]
  const details = [
    type,
    detail('Metrics', ...series.map((s) => summed(nameOf(s.metric), s.day_summary))),
    detail('Granularity', labelOf(PERIOD_TYPES, granularity)),
  ]
  if (hasPeriodSummary({ type: definition.type, granularity, granularityConfigurable })) {
    // A graph of days combines them only once the user switches to a longer period. Which one makes no difference.
    const period = granularity === 'day' ? 'week' : granularity
    const summaries = series.map((s) => periodSummaryFor(s, definition.period_summary, period, metrics))
    const isShared = summaries.every((summary) => summary === summaries[0])
    const values = isShared
      ? [SUMMARY_NAMES[summaries[0]]]
      : series.map((s, i) => summed(nameOf(s.metric), summaries[i]))
    details.push(detail('Days combined by', ...values))
  }
  if (definition.type === 'line') {
    const ranges = definition.series.filter((s) => hasBand(s, definition.period_summary, granularity, metrics)).map((s) => nameOf(s.metric))
    if (ranges.length > 0) details.push(detail('Lowest to highest ride', ...ranges))
    if (definition.compare.length > 0) details.push(detail('Compared with', ...definition.compare.map(earlierName)))
  }
  if (definition.type === 'scatter') details.push(detail('Keep highest results', `${definition.threshold_pct}%`))
  return [
    ...details,
    ...configurable(
      isAboutOneRider(definition) && 'Cyclist',
      granularityConfigurable && 'Granularity',
      definition.type === 'scatter' && definition.threshold_configurable && 'Threshold',
    ),
  ]
}

const KIND_NAMES: Record<SummaryChartDefinition['kind'], string> = { line: 'Line', bars: 'Bar total', radar: 'Radar' }

/** The same for a ready-made chart, from what it is drawn from. null: it can't be drawn yet. */
export function chartDetails(id: ChartId, metrics: MetricInfo[]): Detail[] | null {
  const isRiderRadar = id === 'peak-power-per-cyclist'
  const definition = isRiderRadar || id === 'peak-power' ? POWER_RADAR : SUMMARY_CHARTS[id]
  if (!definition) return null
  const granularity = isRiderRadar ? RIDER_RADAR_PERIOD : definition.granularity
  const details = [
    detail('Shows', isRiderRadar ? riderRadarSubtitle(RIDER_RADAR_PERIOD) : definition.subtitle),
    detail('Type', KIND_NAMES[definition.kind]),
    detail('Metrics', ...chartMetrics(definition, metrics)),
    detail('Granularity', granularity === 'range' ? 'Whole range' : labelOf(PERIOD_TYPES, granularity as PeriodType)),
  ]
  if (granularity !== 'range' && granularity !== 'day') {
    // The charts ask for nothing else, so the server combines days as usual.
    const summaries = definition.series.map((s) => SUMMARY_NAMES[defaultPeriodSummary(s.request.day_summary)])
    details.push(detail('Days combined by', ...new Set(summaries)))
  }
  const ranges = definition.series.filter((s) => s.request.band).map((s) => s.name)
  if (ranges.length > 0) details.push(detail('Lowest to highest ride', ...ranges))
  return [
    ...details,
    ...configurable(isRiderRadar && 'Cyclist', isRiderRadar && 'Granularity', hasPowerUnit(definition) && 'W/kg or W'),
  ]
}

/** Power is loaded in W and in W/kg, under one name: that is one line here. */
function chartMetrics({ series }: SummaryChartDefinition, metrics: MetricInfo[]): string[] {
  const lines = new Map<string, { units: string[]; summary: TotalSummary }>()
  for (const { name: shortName, unit, request } of series) {
    const name = metrics.find((m) => m.key === request.metric)?.name ?? shortName
    const line = lines.get(name) ?? { units: [], summary: request.day_summary }
    if (unit && unit !== name) line.units.push(unit)
    lines.set(name, line)
  }
  return [...lines].map(([name, { units, summary }]) =>
    summed(units.length > 0 ? `${name} [${units.join(' or ')}]` : name, summary),
  )
}
