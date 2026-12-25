import { expect, test } from 'vitest'
import type { SummaryResult } from '../../../api'
import { hasData, timeSeries, totals, type TimeData, type TotalsData } from '../../../charts/chartData'
import { buildTable } from '../../../charts/export/table'
import { buildOption } from '../../../charts/options'
import { buildTooltip } from '../../../charts/tooltip'
import { ADA, BEN, result } from '../../../test/chartData'
import { METRICS } from '../../../test/fakeApi'
import type { GraphDefinition } from './definition'
import { buildGraph, graphNotes, graphRanges, graphRequest, graphSubtitle, keepHighest } from './graphData'
import { sampleSummary } from './sampleData'

const WEEKS = ['2024-03-04', '2024-03-11', '2024-03-18']
const VIEW = { granularity: 'week', threshold: 100 } as const
const SETTINGS = { showAverage: false, groupBy: 'metrics' } as const
const TIME = { granularity: 'week', period_summary: 'sum', granularity_configurable: false } as const

type Line = Extract<GraphDefinition, { type: 'line' }>
const line = (over: Partial<Line> = {}): Line => ({
  type: 'line', series: [{ metric: 'distance_km', day_summary: 'sum', band: false }], ...TIME, compare: [], ...over,
})
const scatter = (threshold_pct: number): GraphDefinition => ({
  type: 'scatter', series: { metric: 'tss', day_summary: 'sum' }, ...TIME, threshold_pct, threshold_configurable: true,
})
const FOUR = line({
  series: [
    { metric: 'distance_km', day_summary: 'sum', band: false },
    { metric: 'intensity_factor', day_summary: 'mean', band: false },
    { metric: 'power_5s_w', day_summary: 'count', band: false },
    { metric: 'temperature_c', day_summary: 'mean', band: false },
  ],
})
const COMPARED = line({ compare: [{ amount: 1, unit: 'year' }, { amount: 2, unit: 'week' }] })

const answer = (periods: string[], ...results: SummaryResult['results']): SummaryResult => ({ periods, results })
type Series = { type: string; yAxisIndex?: number; lineStyle: { type: unknown }; symbol: string; data: { value: number | null; symbol: string }[] }

// --- Requests

test.each(['day', 'week', 'month', 'year'] as const)('a graph over time asks per %s', (period) => {
  expect(graphRequest(line(), period, METRICS)).toEqual({
    granularity: period,
    series: [{ metric: 'distance_km', day_summary: 'sum', period_summary: 'sum', band: false, top: 0 }],
  })
})

test('totals ask for the whole range, and Top 3 for the three highest days', () => {
  const definition: GraphDefinition = {
    type: 'bar_total', series: [{ metric: 'distance_km', summary: 'sum' }, { metric: 'tss', summary: 'top3' }],
  }
  expect(graphRequest(definition, 'day', METRICS)).toEqual({
    granularity: 'range',
    series: [
      { metric: 'distance_km', day_summary: 'sum', band: false, top: 0 },
      { metric: 'tss', day_summary: 'max', band: false, top: 3 },
    ],
  })
})

test('a metric that does not add up is never summed beside one that does, and the chart says so', () => {
  const asked = graphRequest(FOUR, 'week', METRICS).series.map((s) => s.period_summary)
  expect(asked).toEqual(['sum', 'mean', 'sum', 'mean'])
  expect(graphNotes(FOUR, VIEW, [], METRICS)).toEqual([
    "Not summed, because the values don't add up: Intensity factor (IF) (average instead), Temperature (average instead)",
  ])
  expect(graphNotes(FOUR, { ...VIEW, granularity: 'day' }, [], METRICS)).toEqual([])
})

test('per day, the number of days is not asked for', () => {
  const days = line({ period_summary: 'count' })
  expect(graphRequest(days, 'day', METRICS).series[0].period_summary).toBe('sum')
  expect(graphRequest(days, 'week', METRICS).series[0].period_summary).toBe('count')
})

test('compared ranges are the chosen dates, moved back', () => {
  expect(graphRanges(COMPARED, { start: '2024-02-29', end: '2024-03-31' })).toEqual([
    { start: '2024-02-29', end: '2024-03-31' },
    { start: '2023-02-28', end: '2023-03-31' },
    { start: '2024-02-15', end: '2024-03-17' },
  ])
})

// --- The threshold

test.each([
  [0, [null, null, null, 100]],
  [20, [null, null, 80, 100]],
  [50, [null, 50, 80, 100]],
  [100, [0, 50, 80, 100]],
])('a threshold of %d%% counts down from the highest value', (threshold, kept) => {
  expect(keepHighest([0, 50, 80, 100], threshold)).toEqual(kept)
})

test('the threshold follows the range of the values, not only the highest one, and leaves gaps as gaps', () => {
  // From 200 to 300: the highest 20% begins at 280.
  expect(keepHighest([200, null, 270, 280, 300], 20)).toEqual([null, null, null, 280, 300])
  expect(keepHighest([-10, null, 0], 50)).toEqual([null, null, 0])
  for (const threshold of [0, 20, 100]) {
    expect(keepHighest([5, null, 5], threshold)).toEqual([5, null, 5])
    expect(keepHighest([null, null], threshold)).toEqual([null, null])
  }
})

test('hidden points are gone per rider, from the chart, its average, the tooltip and the table', () => {
  const summary = answer(WEEKS, result(1, 0, [100, 200, 190]), result(2, 0, [10, null, 20]))
  const { data, lines } = buildGraph(scatter(20), { granularity: 'week', threshold: 20 }, METRICS, [summary], [ADA, BEN])
  const drawn = buildOption(data, lines, { ...SETTINGS, showAverage: true }).series as (Series & { markLine: { data: unknown } })[]
  expect(drawn.map((s) => s.data)).toEqual([[null, 200, 190], [null, null, 20]])
  expect(drawn[0].markLine.data).toEqual([{ yAxis: 195 }])
  expect(WEEKS.map((_, i) => buildTooltip(data, lines, i, 'metrics').rows.map((r) => `${r.name} ${r.value}`))).toEqual([
    [], ['Ada 200 TSS'], ['Ada 190 TSS', 'Ben 20 TSS'],
  ])
  expect(buildTable(data, lines).rows.map((row) => row.slice(1))).toEqual([[null, null], [200, null], [190, 20]])
  expect(summary.results[0].values).toEqual([100, 200, 190])
})

test.each([
  [0, ["Only each rider's highest value is shown"]],
  [20, ["Only values in the highest 20% of each rider's range are shown"]],
  [100, []],
])('at %d%% the chart says what is hidden', (threshold, notes) => {
  expect(graphNotes(scatter(20), { granularity: 'week', threshold }, [], METRICS)).toEqual(notes)
})

// --- Several metrics

test('each metric of one rider has a line and an axis, which differ in more than colour', () => {
  const summary = answer(
    WEEKS,
    ...[[300, null, 250], [0.7, 0.8, null], [3, 4, 5], [12, 14, 15]].flatMap((values, i) => [result(1, i, values), result(2, i, [1, 1, 1])]),
  )
  const { data, lines } = buildGraph(FOUR, VIEW, METRICS, [summary], [ADA])
  expect(lines.map((l) => l.name)).toEqual([
    'Distance (sum)', 'Intensity factor (IF) (average)', 'Best power 5 s (count)', 'Temperature (average)',
  ])
  const option = buildOption(data, lines, SETTINGS)
  const drawn = option.series as Series[]
  expect(drawn.map((s) => s.yAxisIndex)).toEqual([0, 1, 2, 3])
  expect(drawn[0].data.map((p) => p.value)).toEqual([300, null, 250])
  expect(new Set(drawn.map((s) => s.data[0].symbol)).size).toBe(4)
  expect(new Set(drawn.map((s) => String(s.lineStyle.type))).size).toBe(4)
  expect((option.yAxis as { name: string }[]).map((axis) => axis.name)).toEqual(['● km', '■', '▲ rides', '◆ °C'])
  expect(buildTooltip(data, lines, 1, 'metrics').rows.map((r) => r.value)).toEqual(['No data', '0.8', '4 rides', '14 °C'])
  expect(buildTable(data, lines).columns).toEqual([
    'Week starting', 'Distance (sum) [km]', 'Intensity factor (IF) (average)', 'Best power 5 s (count) [rides]', 'Temperature (average) [°C]',
  ])
})

test('a metric that is off in the legend takes its axis along', () => {
  const summary = answer(WEEKS, ...[0, 1, 2, 3].map((i) => result(1, i, [i, i, i])))
  const { data, lines } = buildGraph(FOUR, VIEW, METRICS, [summary], [ADA])
  const option = buildOption(data, lines.slice(2), SETTINGS)
  expect((option.yAxis as { name: string }[]).map((axis) => axis.name)).toEqual(['▲ rides', '◆ °C'])
  expect((option.series as Series[]).map((s) => s.yAxisIndex)).toEqual([0, 1])
})

// --- Compared periods

test('compared weeks match by their place, also when one range has a week more, and name their own dates', () => {
  // 25 December 2023 to 7 January 2024 is two weeks; the same dates a year before touch three.
  const now = answer(['2023-12-25', '2024-01-01'], result(1, 0, [100, 200]), result(2, 0, [1, 1]))
  const before = answer(['2022-12-19', '2022-12-26', '2023-01-02'], result(1, 0, [50, null, 70]))
  const definition = line({ compare: [{ amount: 1, unit: 'year' }] })
  const { data, lines } = buildGraph(definition, VIEW, METRICS, [now, before], [ADA])
  expect(lines.map((l) => l.name)).toEqual(['Chosen dates', '1 year earlier'])
  const option = buildOption(data, lines, SETTINGS)
  expect((option.xAxis as { data: string[] }).data).toEqual(['25/12\n2023', '01/01\n2024', ''])
  const drawn = option.series as Series[]
  expect(drawn.map((s) => s.data.map((p) => p.value))).toEqual([[100, 200], [50, null, 70]])
  expect(drawn[0].lineStyle.type).not.toBe(drawn[1].lineStyle.type)

  const tooltip = (i: number) => {
    const { title, rows } = buildTooltip(data, lines, i, 'metrics')
    return [title, ...rows.map((r) => `${r.name}: ${r.value}`)]
  }
  expect(tooltip(1)).toEqual([
    'Week 2', 'Chosen dates · 01/01/2024 · week: 200 km', '1 year earlier · 26/12/2022 · week: No data',
  ])
  expect(tooltip(2)).toEqual(['Week 3', '1 year earlier · 02/01/2023 · week: 70 km'])

  const week = (day: string) => ({ day, granularity: 'week' })
  expect(buildTable(data, lines)).toEqual({
    columns: ['Week starting', 'Chosen dates [km]', '1 year earlier: week starting', '1 year earlier [km]'],
    rows: [
      [week('2023-12-25'), 100, week('2022-12-19'), 50],
      [week('2024-01-01'), 200, week('2022-12-26'), null],
      [null, null, week('2023-01-02'), 70],
    ],
  })
})

test('29 February has no day beside it in a year without one', () => {
  const now = answer(['2024-02-28', '2024-02-29'], result(1, 0, [10, 20]))
  const before = answer(['2023-02-28'], result(1, 0, [5]))
  const definition = line({ granularity: 'day', compare: [{ amount: 1, unit: 'year' }] })
  const { data, lines } = buildGraph(definition, { ...VIEW, granularity: 'day' }, METRICS, [now, before], [ADA])
  expect(buildTable(data, lines).rows.map((row) => row.at(-1))).toEqual([5, null])
  expect(buildTooltip(data, lines, 1, 'metrics').rows.map((r) => r.value)).toEqual(['20 km'])
})

test('a rider without rides on the chosen dates can still have earlier ones', () => {
  const now = answer(WEEKS, result(1, 0, [null, null, null]))
  const before = answer(WEEKS, result(1, 0, [null, 5, null]))
  const { data } = buildGraph(line({ compare: [{ amount: 1, unit: 'year' }] }), VIEW, METRICS, [now, before], [ADA])
  expect([0, 1].map((id) => hasData(data, id))).toEqual([false, true])
  expect(timeSeries(data as TimeData, 0).values).toEqual([null, null, null])
})

test('the notes give the dates of each compared range', () => {
  const ranges = graphRanges(COMPARED, { start: '2024-03-01', end: '2024-03-31' })
  expect(graphNotes(COMPARED, VIEW, ranges, METRICS)).toEqual([
    '1 year earlier: 01/03/2023 to 31/03/2023', '2 weeks earlier: 16/02/2024 to 17/03/2024',
  ])
})

// --- Bars

test('Top 3 is three bars on one scale, best first, with their dates; fewer days leave a gap', () => {
  const definition: GraphDefinition = {
    type: 'bar_total', series: [{ metric: 'distance_km', summary: 'top3' }, { metric: 'tss', summary: 'sum' }],
  }
  const top = (days: [string, number][]) => days.map(([day, value]) => ({ day, value }))
  const summary = answer(
    ['2024-03-01'],
    { ...result(1, 0, [200]), top: top([['2024-03-05', 200], ['2024-03-09', 150], ['2024-03-02', 100]]) },
    result(1, 1, [900]),
    { ...result(2, 0, [50]), top: top([['2024-03-07', 50]]) },
    result(2, 1, [null]),
  )
  const { data, lines } = buildGraph(definition, VIEW, METRICS, [summary], [ADA, BEN])
  expect([1, 2].map((id) => totals(data as TotalsData, id))).toEqual([[200, 150, 100, 900], [50, null, null, null]])
  const [ada, ben] = buildOption(data, lines, SETTINGS).series as Series[]
  expect(ada.data.map((p) => p.value)).toEqual([1, 0.75, 0.5, 1])
  expect(ben.data.map((p) => p.value)).toEqual([0.25, null, null, null])
  expect(buildTooltip(data, lines, 1, 'metrics')).toMatchObject({
    title: 'Distance, 2nd best', rows: [{ value: '150 km · 09/03/2024' }, { value: 'No data' }],
  })
  const table = buildTable(data, lines)
  expect(table.columns).toEqual([
    'Rider', 'Distance, best [km]', 'Distance, best date', 'Distance, 2nd best [km]', 'Distance, 2nd best date',
    'Distance, 3rd best [km]', 'Distance, 3rd best date', 'TSS (sum) [TSS]',
  ])
  expect(table.rows[1]).toEqual(['Ben', 50, { day: '2024-03-07', granularity: 'day' }, null, null, null, null, null])
})

test('bars over time start at 0, and a week without rides has no bar', () => {
  const definition: GraphDefinition = { type: 'bar_time', series: { metric: 'distance_km', day_summary: 'sum' }, ...TIME }
  const { data, lines } = buildGraph(definition, VIEW, METRICS, [answer(WEEKS, result(1, 0, [300, null, 0]))], [ADA])
  const option = buildOption(data, lines, SETTINGS)
  expect(option.yAxis).toMatchObject({ scale: false })
  const [bars] = option.series as { type: string; data: { value: number | null; label: { formatter: string } }[] }[]
  expect(bars.type).toBe('bar')
  expect(bars.data.map((p) => [p.value, p.label.formatter])).toEqual([[300, '300'], [null, ''], [0, '0']])
})

// --- Names

test('the subtitle says what a value is', () => {
  expect(graphSubtitle(line(), 'day', METRICS)).toBe('Distance, sum per day · km')
  expect(graphSubtitle(line(), 'week', METRICS)).toBe('Distance, sum per day · per week, sum of the days · km')
  const rides = line({ series: [{ metric: 'power_5s_w', day_summary: 'count', band: false }] })
  expect(graphSubtitle(rides, 'month', METRICS)).toBe('Best power 5 s, count per day · per month, sum of the days · rides')
  expect(graphSubtitle(line({ period_summary: 'count' }), 'week', METRICS)).toMatch(/ · days$/)
})

// --- The preview's made-up answers have the shape of the real ones

test('made-up weeks start on Monday, and a longer period adds up its days', () => {
  const request = { start_date: '2024-02-28', end_date: '2024-03-12', rider_ids: [1] }
  const series = [{ metric: 'distance_km', day_summary: 'sum', band: true, top: 0 } as const]
  const weeks = sampleSummary({ ...request, granularity: 'week', series })
  const days = sampleSummary({ ...request, granularity: 'day', series })
  expect(weeks.periods).toEqual(['2024-02-26', '2024-03-04', '2024-03-11'])
  expect(days.periods).toHaveLength(14)
  const sum = (values: (number | null)[]) => values.reduce<number>((total, v) => total + (v ?? 0), 0)
  expect(sum(weeks.results[0].values)).toBeCloseTo(sum(days.results[0].values))
  expect(days.results[0].values).toContain(null)
})
