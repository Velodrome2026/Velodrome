import { expect, test } from 'vitest'
import { SUMMARY_CHARTS, toChartData } from '../pages/dashboard/summaryCharts'
import { ADA, BEN, climb, result } from '../test/chartData'
import { average, formatValue, hasData, type ChartData } from './chartData'
import { buildOption, isMarked, shortGaps } from './options'
import { buildTooltip, renderTooltip } from './tooltip'

const DAYS = ['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02']
const SETTINGS = { showAverage: false, groupBy: 'metrics' } as const

type Point = { value: number | null; symbol: string; label: { formatter: string } }
type Series = { type: string; data: Point[]; connectNulls?: boolean; markLine?: { data: unknown[] } }
const seriesOf = (...args: Parameters<typeof buildOption>) => buildOption(...args).series as Series[]

const totalsOf = (kind: 'bars' | 'radar', units: string[], ada: (number | null)[], ben: (number | null)[]): ChartData => ({
  kind,
  metrics: units.map((unit, i) => ({ name: `M${i}`, unit })),
  summary: {
    periods: [DAYS[0]],
    results: [...ada.map((v, i) => result(1, i, [v])), ...ben.map((v, i) => result(2, i, [v]))],
  },
})

test('the average counts only periods with a value, and a real 0 is a value', () => {
  expect(average([100, null, 200, null])).toBe(150)
  expect(average([0, 100, null])).toBe(50)
  expect(average([null, null])).toBeNull()
})

test('days without data stay gaps, never 0 or the average', () => {
  const [line] = seriesOf(climb(DAYS, result(1, 0, [100, null, null, 300])), [ADA], { ...SETTINGS, showAverage: true })
  expect(line.data.map((p) => p.value)).toEqual([100, null, null, 300])
  expect(line.connectNulls).toBe(false)
  expect(line.markLine!.data).toEqual([{ yAxis: 200 }])
})

test('a rider who is not in the answer has no data and no average line', () => {
  const data = climb(DAYS, result(1, 0, [1, 2, 3, 4]))
  expect(hasData(data, BEN.riderId)).toBe(false)
  const [line] = seriesOf(data, [BEN], { ...SETTINGS, showAverage: true })
  expect(line.data.map((p) => p.value)).toEqual([null, null, null, null])
  expect(line.markLine).toBeUndefined()
})

test('labels keep the order of the periods and show the year across New Year', () => {
  const { xAxis } = buildOption(climb(DAYS, result(1, 0, [1, 2, 3, 4])), [ADA], SETTINGS) as { xAxis: { data: string[] } }
  expect(xAxis.data).toEqual(['30/12\n2025', '31/12\n2025', '01/01\n2026', '02/01\n2026'])
})

test('in a long range, only a day alone between gaps has a marker', () => {
  const values: (number | null)[] = Array.from({ length: 60 }, () => 5)
  values[10] = values[12] = null
  expect(values.flatMap((_, i) => (isMarked(values, i) ? [i] : []))).toEqual([11])
})

// --- Short gaps in the daily line charts

const missing = (days: number): null[] => Array.from({ length: days }, () => null)
const joined = (periods: string[], ...results: Parameters<typeof climb>[1][]) =>
  ({ ...climb(periods, ...results), joinsShortGaps: true }) as ChartData
const daysOf = (count: number) =>
  Array.from({ length: count }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10))

test.each<[string, (number | null)[], [number, number][]]>([
  ['1 missing day', [5, null, 6], [[0, 2]]],
  ['7 missing days', [5, ...missing(7), 6], [[0, 8]]],
  ['8 missing days', [5, ...missing(8), 6], []],
  ['a single day between two gaps', [5, null, 6, null, null, 7], [[0, 2], [2, 5]]],
  ['a short gap beside a long one', [5, ...missing(8), 6, null, 7], [[9, 11]]],
  ['nothing before the first value or after the last', [null, 5, 6, null], []],
  ['a real 0 is a value', [5, 0, 6], []],
  ['one value', [null, 5, null], []],
  ['no value', missing(3), []],
])('short gaps: %s', (_, values, expected) => {
  expect(shortGaps(values)).toEqual(expected)
})

test('a short gap gets a thin, silent line between the measured days, and the missing days stay null', () => {
  const values = [100, null, 300, null, 200]
  const option = buildOption(joined(daysOf(5), result(1, 0, values)), [ADA], { ...SETTINGS, showAverage: true })
  const [gaps, line] = option.series as (Series & Record<string, unknown>)[]
  expect(gaps).toMatchObject({ silent: true, symbol: 'none', tooltip: { trigger: 'none' }, lineStyle: { width: 1, opacity: 0.35 } })
  expect(gaps.data).toEqual([[0, 100], [2, 300], [2, null], [2, 300], [4, 200], [4, null]])
  expect(gaps.markLine).toBeUndefined()
  expect(line).toMatchObject({ data: values, connectNulls: false, smooth: 0, markLine: { data: [{ yAxis: 200 }] } })
})

test('a hidden rider has no lines across gaps either', () => {
  const data = joined(DAYS, result(1, 0, [1, null, 3, 4]), result(2, 0, [1, 2, 3, 4]))
  expect(seriesOf(data, [ADA, BEN], SETTINGS)).toHaveLength(3)
  expect(seriesOf(data, [BEN], SETTINGS)).toHaveLength(1)
})

test.each([[31, 'emptyDiamond', 6], [32, 'diamond', 5], [100, 'diamond', 5]])(
  'in %i days every value has a marker: %s of %i pixels',
  (count, symbol, symbolSize) => {
    const data = joined(daysOf(count), result(1, 0, Array.from({ length: count }, () => 5)))
    expect(seriesOf(data, [{ ...ADA, shape: 3 }], SETTINGS)).toMatchObject([{ symbol, symbolSize, showAllSymbol: true }])
  },
)

test('over 100 days, only a day alone between missing days has a marker, small and filled', () => {
  const values: (number | null)[] = Array.from({ length: 101 }, () => 5)
  values[50] = values[52] = values[1] = null
  const line = seriesOf(joined(daysOf(101), result(1, 0, values)), [{ ...ADA, shape: 3 }], SETTINGS).at(-1)!
  expect(line).toMatchObject({ symbolSize: 4, smooth: 0 })
  expect(line.data.map((p) => p.value)).toEqual(values)
  const marked = line.data.flatMap(({ value, symbol }, i) => (value !== null && symbol !== 'none' ? [[i, symbol]] : []))
  expect(marked).toEqual([[0, 'diamond'], [51, 'diamond']])
})

test('beside lines across gaps, the band is straight and stays empty on missing days; elsewhere it stays smooth', () => {
  const answer = result(1, 0, [5, null, 6, 5], [3, null, 4, 3], [8, null, 9, 7])
  const [low, height, gaps, line] = seriesOf(joined(DAYS, answer), [ADA], SETTINGS)
  expect(low).toMatchObject({ smooth: 0, data: [3, null, 4, 3] })
  expect(height).toMatchObject({ smooth: 0, data: [5, null, 5, 4] })
  expect(low.connectNulls ?? height.connectNulls ?? false).toBe(false)
  expect(gaps.data).toEqual([[0, 5], [2, 6], [2, null]])
  expect(line).toMatchObject({ smooth: 0 })
  expect(seriesOf(climb(DAYS, answer), [ADA], SETTINGS)).toMatchObject([{ smooth: 0.3 }, { smooth: 0.3 }, { smooth: 0.3 }])
})

test('the seven daily line charts join short gaps, in W and in W/kg, and the weekly one does not', () => {
  const lines = Object.entries(SUMMARY_CHARTS).filter(([, chart]) => chart.kind === 'line')
  const joining = (unit: 'W' | 'W/kg') =>
    lines.flatMap(([id, chart]) => {
      const results = chart.series.map((_, i) => result(1, i, [1, null, 3, 4]))
      const drawn = seriesOf(toChartData(chart, { periods: DAYS, results }, unit), [ADA], SETTINGS)
      return drawn.some((s) => Array.isArray(s.data[0])) ? [id] : []
    })
  const daily = [
    'average-ride-temperature', 'climb-trend', 'distance-trend', 'power-5s', 'power-1min', 'power-5min', 'power-20min',
  ]
  expect(joining('W')).toEqual(daily)
  expect(joining('W/kg')).toEqual(daily)
  expect(lines.map(([id]) => id).filter((id) => !daily.includes(id))).toEqual(['tss-weekly-average'])
})

test('a band is as high as the difference, and missing where the value is', () => {
  const data = climb(DAYS, result(1, 0, [5, null, 5, 5], [-2, null, 3, 4], [6, null, 7, 8]))
  const [low, height, line] = seriesOf(data, [ADA], SETTINGS)
  expect(low.data).toEqual([-2, null, 3, 4])
  expect(height.data).toEqual([8, null, 4, 4])
  expect(line.data[0].value).toBe(5)
})

test('bars with different units are drawn against the highest rider, with the real number on them', () => {
  const [ada, ben] = seriesOf(totalsOf('bars', ['km', 'm'], [1000, 5000], [2000, null]), [ADA, BEN], SETTINGS)
  expect(ada.data.map((p) => [p.value, p.label.formatter])).toEqual([[0.5, '1,000'], [1, '5,000']])
  expect(ben.data.map((p) => [p.value, p.label.formatter])).toEqual([[1, '2,000'], [null, '']])
})

test('bars with one unit keep their values', () => {
  const [ada] = seriesOf(totalsOf('bars', ['W/kg', 'W/kg'], [16, 5], [17, 6]), [ADA, BEN], SETTINGS)
  expect(ada.data.map((p) => p.value)).toEqual([16, 5])
})

test('grouped by riders, the tooltip of a bar is about its rider', () => {
  const data = totalsOf('bars', ['km', 'm'], [1000, 5000], [2000, null])
  const tooltip = buildTooltip(data, [ADA, BEN], 3, 'riders')
  expect(tooltip.title).toBe('Ben')
  expect(tooltip.rows.map((r) => `${r.name} ${r.value}`)).toEqual(['M0 2,000 km', 'M1 No data'])
})

test('grouped by riders, there is a bar per rider and metric, over the riders\' names', () => {
  const data = totalsOf('bars', ['km', 'm'], [1000, 5000], [2000, null])
  const option = buildOption(data, [ADA, BEN], { showAverage: false, groupBy: 'riders' })
  const [metrics, riders] = option.xAxis as { data: string[] }[]
  expect(metrics.data).toEqual(['M0 [km]', 'M1 [m]', 'M0 [km]', 'M1 [m]'])
  expect(riders.data).toEqual(['Ada', 'Ben'])
  expect((option.series as Series[])[0].data.map((p) => p.value)).toEqual([0.5, 1, 1, null])
})

test('a radar closes its shape and leaves a gap for a missing value', () => {
  const [ada] = seriesOf(totalsOf('radar', ['W', 'W', 'W'], [500, null, 200], [1000, 300, 200]), [ADA, BEN], SETTINGS)
  expect(ada.data).toEqual([[0.5, 0], [null, 1], [1, 2], [0.5, 3]])
})

test('the tooltip has every rider, with the unit, and a name is never read as HTML', () => {
  const data = climb(DAYS, result(1, 0, [1200, 2, 3, 4], [5, 1, 1, 1], [1300, 9, 9, 9]))
  const tooltip = buildTooltip(data, [ADA, { ...BEN, name: '<b>Ben</b>' }], 0, 'metrics')
  expect(tooltip.title).toBe('30/12/2025')
  expect(tooltip.rows.map((r) => r.value)).toEqual(['1,200 m (5 to 1,300)', 'No data'])
  const element = renderTooltip(tooltip)
  expect(element.querySelector('b')).toBeNull()
  expect(element).toHaveTextContent('<b>Ben</b>')
})

test('numbers', () => {
  expect([5092.4, 21.44, 0.853, 0, -3.25].map((v) => formatValue(v))).toEqual(['5,092', '21.4', '0.85', '0', '-3.25'])
})

test('dots are drawn in a row of their own, with their gaps, and stand beside the value in the tooltip', () => {
  const line = climb(DAYS, result(1, 0, [15.2, null, 14, 13]), result(1, 1, [68.4, 68, null, 67]))
  const data = { ...line, dots: { name: 'Weight', unit: 'kg' } } as ChartData
  const option = buildOption(data, [ADA], { ...SETTINGS, showAverage: true })
  const [power, weight] = option.series as (Series & { yAxisIndex?: number })[]
  expect(power.data.map((p) => p.value)).toEqual([15.2, null, 14, 13])
  expect(weight).toMatchObject({ type: 'scatter', yAxisIndex: 1, data: [68.4, 68, null, 67] })
  expect(weight.markLine).toBeUndefined()
  expect(DAYS.map((_, i) => buildTooltip(data, [ADA], i, 'metrics').rows[0].value)).toEqual([
    '15.2 m · 68.4 kg', 'No data · 68 kg', '14 m', '13 m · 67 kg',
  ])
})

test('benchmark levels are areas behind the riders, and the highest level is the scale', () => {
  const levels = [{ name: '10th', values: [600, 300, 100] }, { name: '90th', values: [1000, 500, 200] }]
  const data = { ...totalsOf('radar', ['W', 'W', 'W'], [900, null, 220], [350, 400, 150]), levels } as ChartData
  const option = buildOption(data, [ADA, BEN], SETTINGS)
  const [p90, p10, ada] = option.series as (Series & { name: string; silent?: boolean })[]
  expect([p90.name, p10.name, ada.name]).toEqual(['90th', '10th', 'Ada'])
  expect(p90.data).toEqual([[1, 0], [1, 1], [1, 2], [1, 3]])
  expect(p10.data).toEqual([[0.6, 0], [0.6, 1], [0.5, 2], [0.6, 3]])
  expect(ada.data).toEqual([[0.9, 0], [null, 1], [1.1, 2], [0.9, 3]])
  // Nobody is cut off: a rider above the highest level, or below half of it.
  expect(option.radiusAxis).toMatchObject({ min: 0.3, max: 1.1 })
  expect(buildTooltip(data, [ADA], 2, 'metrics').note).toBe('Benchmarks: 10th 100 · 90th 200')
})

test('all days since 2015 for a whole roster, with the lowest and highest, fit on one axis', () => {
  const days = Array.from({ length: 4000 }, (_, i) => new Date(Date.UTC(2015, 0, 1 + i)).toISOString().slice(0, 10))
  const riders = Array.from({ length: 30 }, (_, i) => ({ ...ADA, riderId: i }))
  const flat = (value: number) => days.map(() => value)
  const results = riders.map(({ riderId }) => result(riderId, 0, flat(20), flat(riderId - 5), flat(riderId + 30)))
  const { yAxis } = buildOption(climb(days, ...results), riders, SETTINGS) // 360,000 values
  expect(yAxis).toMatchObject({ dataMin: -5, dataMax: 59 })
})
