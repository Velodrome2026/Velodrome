import type { Graph, View, ViewInput } from '../../api'
import type { components } from '../../api-types'

/** Saved views store these ids (docs/api-contract.md). */
export type ChartId = NonNullable<components['schemas']['ChartRef']['basic']>

export const CHART_GROUPS = ['Training', 'Performance', 'Metrics', 'Rider Comparison'] as const
export type ChartGroup = (typeof CHART_GROUPS)[number]

/** The ready-made charts, in the order of the old app. */
export const CHARTS: { id: ChartId; name: string; group: ChartGroup }[] = [
  { id: 'trainings-total', name: 'Trainings Total', group: 'Training' },
  { id: 'average-ride-temperature', name: 'Average Ride Temperature', group: 'Training' },
  { id: 'climb-trend', name: 'Climb Trend', group: 'Training' },
  { id: 'distance-trend', name: 'Distance Trend', group: 'Training' },
  { id: 'tss-weekly-average', name: 'TSS Weekly Average', group: 'Training' },
  { id: 'best-powers', name: 'Best Powers', group: 'Performance' },
  { id: 'power-5s', name: 'Power 5s Sprint', group: 'Performance' },
  { id: 'power-1min', name: 'Power 60s Surge', group: 'Performance' },
  { id: 'power-5min', name: 'Power 5min', group: 'Performance' },
  { id: 'power-20min', name: 'Power 20min', group: 'Performance' },
  { id: 'peak-power', name: 'Absolute/Relative Peak Power', group: 'Performance' },
  { id: 'sleep-hours', name: 'Sleep hours', group: 'Metrics' },
  { id: 'sleep-quality', name: 'Sleep quality', group: 'Metrics' },
  { id: 'fatigue-sleep-more', name: 'Fatigue sleep more', group: 'Metrics' },
  { id: 'fatigue-activity-desire', name: 'Fatigue activity desire', group: 'Metrics' },
  { id: 'fatigue-level-today', name: 'Fatigue level today', group: 'Metrics' },
  { id: 'mood-feeling', name: 'Mood feeling', group: 'Metrics' },
  { id: 'mood-train-satisfaction', name: 'Mood train satisfaction', group: 'Metrics' },
  { id: 'stress-levels', name: 'Stress levels', group: 'Metrics' },
  { id: 'travel-hours', name: 'Travel hours', group: 'Metrics' },
  { id: 'peak-power-per-cyclist', name: 'Absolute/Relative Peak Power Per Cyclist', group: 'Rider Comparison' },
]

export const DEFAULT_CHARTS: ChartId[] = ['trainings-total', 'average-ride-temperature', 'climb-trend']

export const chartName = (id: ChartId) => CHARTS.find((chart) => chart.id === id)!.name

/** The nine questionnaire charts stay in the list, but the server has no values for them yet (#40). */
export const isAvailable = (id: ChartId) => CHARTS.find((chart) => chart.id === id)!.group !== 'Metrics'

// --- The user's own graphs, beside the ready-made charts

/** A graph's id in the page's list of charts, so the lists that browsers already keep stay valid. */
export type GraphKey = `graph-${number}`
export type ShownId = ChartId | GraphKey

export const graphKey = (graphId: number): GraphKey => `graph-${graphId}`

/** The graph's id on the server. null: a ready-made chart. */
export const graphIdOf = (id: ShownId): number | null => (id.startsWith('graph-') ? Number(id.slice(6)) : null)

/** Without the graphs that were deleted. While the graphs load, or when that failed (null), nobody knows, so all stay. */
export const existing = (ids: ShownId[], graphs: Graph[] | null): ShownId[] =>
  graphs === null ? ids : ids.filter((id) => graphIdOf(id) === null || graphs.some((g) => graphKey(g.graph_id) === id))

/** A chart that is switched on goes to the top of the page. */
export const toggleChart = (shown: ShownId[], id: ShownId): ShownId[] =>
  shown.includes(id) ? shown.filter((other) => other !== id) : [id, ...shown]

// --- What a saved view stores (docs/api-contract.md)

/** The view's charts and graphs, also graphs that were deleted since: see `existing`. */
export const chartsOfView = (view: View): ShownId[] =>
  view.shown.flatMap(({ basic, graph_id }) => basic ?? (graph_id ? graphKey(graph_id) : []))

const toRef = (id: ShownId) => {
  const graph_id = graphIdOf(id)
  return graph_id === null ? { basic: id as ChartId } : { graph_id }
}

/** Every ready-made chart and every graph has a chip, so all are available. */
export function viewCharts(shown: ShownId[], graphs: Graph[] | null): Pick<ViewInput, 'shown' | 'available'> {
  const ownGraphs = graphs?.map((graph) => graphKey(graph.graph_id)) ?? shown.filter((id) => graphIdOf(id) !== null)
  return { shown: shown.map(toRef), available: [...CHARTS.map(({ id }) => id), ...ownGraphs].map(toRef) }
}

/** Charts per row. */
export type Columns = 1 | 2 | 3

// --- Checks of what was read from the browser's storage

export const isChartList = (value: unknown): value is ShownId[] =>
  Array.isArray(value) &&
  new Set(value).size === value.length &&
  value.every((id) => CHARTS.some((chart) => chart.id === id) || (typeof id === 'string' && /^graph-[1-9]\d*$/.test(id)))

export const isColumns = (value: unknown): value is Columns => value === 1 || value === 2 || value === 3
