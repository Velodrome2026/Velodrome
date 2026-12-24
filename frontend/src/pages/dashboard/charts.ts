import type { View, ViewInput } from '../../api'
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

/** A chart that is switched on goes to the top of the page. */
export const toggleChart = (shown: ChartId[], id: ChartId): ChartId[] =>
  shown.includes(id) ? shown.filter((other) => other !== id) : [id, ...shown]

// --- What a saved view stores (docs/api-contract.md)

/** The view's ready-made charts. Others are skipped. */
export const chartsOfView = (view: View): ChartId[] => view.shown.flatMap(({ basic }) => basic ?? [])

/** Every ready-made chart has a chip, so all are available. */
export const viewCharts = (shown: ChartId[]): Pick<ViewInput, 'shown' | 'available'> => ({
  shown: shown.map((basic) => ({ basic })),
  available: CHARTS.map(({ id }) => ({ basic: id })),
})

/** Charts per row. */
export type Columns = 1 | 2 | 3

// --- Checks of what was read from the browser's storage

export const isChartList = (value: unknown): value is ChartId[] =>
  Array.isArray(value) &&
  new Set(value).size === value.length &&
  value.every((id) => CHARTS.some((chart) => chart.id === id))

export const isColumns = (value: unknown): value is Columns => value === 1 || value === 2 || value === 3
