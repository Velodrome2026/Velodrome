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

const isOwn = (id: ShownId) => graphIdOf(id) !== null

// --- What a saved view stores (docs/api-contract.md): the charts on the page, and the menu they are chosen from

const idsOf = (refs: View['shown']): ShownId[] =>
  refs.flatMap(({ basic, graph_id }) => basic ?? (graph_id ? graphKey(graph_id) : []))

/** The view's charts and graphs, also graphs that were deleted since: see `existing`. */
export const chartsOfView = (view: View): ShownId[] => idsOf(view.shown)

/** What is on the page is always in the menu, whatever the view says. */
const menuOfView = (view: View): ShownId[] => [...new Set(idsOf([...view.shown, ...view.available]))]

/** All charts and graphs, in the order of the menu. `known` are the own graphs to go by while the list isn't there. */
const everyId = (graphs: Graph[] | null, known: ShownId[]): ShownId[] => [
  ...CHARTS.map(({ id }) => id),
  ...(graphs ? graphs.map((graph) => graphKey(graph.graph_id)) : known.filter(isOwn)),
]

/**
 * An own graph with a higher id than every own graph in the view, so it may have been made after the view was saved.
 * One that was there but unticked looks the same, so opening the view doesn't untick it again: with graphs 1 to 5 and
 * only 1 ticked, 2 to 5 keep the tick they have. A view without own graphs never unticks any.
 */
function isNewer(id: ShownId, menu: ShownId[]): boolean {
  const newest = Math.max(0, ...menu.map((inMenu) => graphIdOf(inMenu) ?? 0)) // also one that was deleted since
  return (graphIdOf(id) ?? 0) > newest
}

/**
 * What is unticked once the view is open: all that is not in its menu. Newer graphs stay as they are. While the graphs
 * load, or when that failed (null), nobody knows which other graphs there are. Then no graph is unticked that wasn't.
 */
export function untickedByView(view: View, unticked: ShownId[], graphs: Graph[] | null): ShownId[] {
  const menu = menuOfView(view)
  return everyId(graphs, unticked).filter((id) => (isNewer(id, menu) ? unticked.includes(id) : !menu.includes(id)))
}

/** The page or the menu is no longer as the view has it. Deleted graphs don't count, nor do the ticks of newer ones. */
export function isViewChanged(view: View, shown: ShownId[], unticked: ShownId[], graphs: Graph[] | null): boolean {
  // Without the list of graphs only the ready-made charts of the menu can be compared.
  const asText = (ids: ShownId[]) => (graphs ? ids : ids.filter((id) => !isOwn(id))).toSorted().join()
  return (
    existing(chartsOfView(view), graphs).join() !== shown.join() ||
    asText(untickedByView(view, unticked, graphs)) !== asText(unticked)
  )
}

const toRef = (id: ShownId) => {
  const graph_id = graphIdOf(id)
  return graph_id === null ? { basic: id as ChartId } : { graph_id }
}

/**
 * `available` is the menu: every chart and graph that isn't unticked. When a view is updated without the list of graphs
 * (null), it keeps the ones it has.
 */
export function viewCharts(
  shown: ShownId[],
  unticked: ShownId[],
  graphs: Graph[] | null,
  view?: View,
): Pick<ViewInput, 'shown' | 'available'> {
  const known = [...new Set([...(view ? menuOfView(view) : []), ...shown])]
  const available = everyId(graphs, known).filter((id) => shown.includes(id) || !unticked.includes(id))
  return { shown: shown.map(toRef), available: available.map(toRef) }
}

/** Charts per row. */
export type Columns = 1 | 2 | 3

// --- Checks of what was read from the browser's storage

export const isChartList = (value: unknown): value is ShownId[] =>
  Array.isArray(value) &&
  new Set(value).size === value.length &&
  value.every((id) => CHARTS.some((chart) => chart.id === id) || (typeof id === 'string' && /^graph-[1-9]\d*$/.test(id)))

export const isColumns = (value: unknown): value is Columns => value === 1 || value === 2 || value === 3
