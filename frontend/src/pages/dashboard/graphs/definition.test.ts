import { expect, test } from 'vitest'
import { earlierRange } from '../../../lib/dates'
import { METRICS } from '../../../test/fakeApi'
import {
  canAddMetric,
  canCompare,
  canHaveBand,
  EMPTY_FORM,
  leftOut,
  newCompare,
  periodSummariesFor,
  repeats,
  summariesFor,
  toDefinition,
  toForm,
  type GraphDefinition,
  type GraphForm,
  type SeriesForm,
} from './definition'

const series = (metric: string, summary: SeriesForm['summary'] = 'mean', band = false, id = 0): SeriesForm => ({ id, metric, summary, band })
const form = (over: Partial<GraphForm>): GraphForm => ({ ...EMPTY_FORM, ...over })
const define = (over: Partial<GraphForm>) => toDefinition(form(over), METRICS)

const TIME = { granularity: 'day', period_summary: 'mean', granularity_configurable: false }
const MIXED = [series('distance_km', 'sum', false, 0), series('intensity_factor', 'mean', false, 1)]

test('without a metric there is nothing to save, whatever the type', () => {
  for (const type of ['line', 'bar_total', 'bar_time', 'scatter'] as const) expect(define({ type })).toBeNull()
})

test('each type has its own definition', () => {
  const one: Partial<GraphForm> = { series: [series('distance_km', 'sum')], granularity: 'week' }
  const time = { granularity: 'week', period_summary: 'sum', granularity_configurable: false }
  expect(define({ ...one, type: 'line' })).toEqual({
    type: 'line', series: [{ metric: 'distance_km', day_summary: 'sum', band: false }], ...time, compare: [],
  })
  expect(define({ ...one, type: 'bar_total' })).toEqual({
    type: 'bar_total', series: [{ metric: 'distance_km', summary: 'sum' }],
  })
  expect(define({ ...one, type: 'bar_time' })).toEqual({
    type: 'bar_time', series: { metric: 'distance_km', day_summary: 'sum' }, ...time,
  })
  expect(define({ ...one, type: 'scatter', threshold: 0, thresholdConfigurable: true })).toEqual({
    type: 'scatter', series: { metric: 'distance_km', day_summary: 'sum' }, ...time,
    threshold_pct: 0, threshold_configurable: true,
  })
})

test('a type with one metric uses the first one, and the others come back', () => {
  const two = { series: [series('tss'), series('distance_km', 'mean', false, 1)] }
  expect(define({ ...two, type: 'scatter' })).toMatchObject({ series: { metric: 'tss' } })
  expect(define({ ...two, type: 'line' })?.series).toHaveLength(2)
})

test('power has no sum, and Top 3 is only for totals', () => {
  expect(summariesFor('line', series('power_5s_w'), METRICS)).toEqual(['mean', 'max', 'min', 'count'])
  expect(summariesFor('line', series('distance_km'), METRICS)).toEqual(['sum', 'mean', 'max', 'min', 'count'])
  expect(summariesFor('bar_total', series('power_5s_w'), METRICS)).toEqual(['mean', 'max', 'min', 'count', 'top3'])
})

test('a metric or type without the chosen summary gets one that is allowed', () => {
  expect(define({ series: [series('power_5s_w', 'sum')] })).toMatchObject({ series: [{ day_summary: 'mean' }] })
  expect(define({ series: [series('power_5s_w', 'top3')] })).toMatchObject({ series: [{ day_summary: 'max' }] })
})

test('days are combined like the first metric, until something else is chosen', () => {
  const week = { granularity: 'week' } as const
  expect(define({ ...week, series: [series('distance_km', 'sum')] })).toMatchObject({ period_summary: 'sum' })
  expect(define({ ...week, series: [series('power_5s_w', 'max')] })).toMatchObject({ period_summary: 'max' })
  // The number of rides of a week is the sum of its days.
  expect(define({ ...week, series: [series('power_5s_w', 'count')] })).toMatchObject({ period_summary: 'sum' })
  expect(define({ ...week, series: [series('distance_km', 'sum')], periodSummary: 'max' })).toMatchObject({ period_summary: 'max' })
})

test('a sum per period is offered only when a metric adds up, and never sent otherwise', () => {
  const week = { granularity: 'week', periodSummary: 'sum' } as const
  const power = form({ ...week, series: [series('power_5s_w', 'max')] })
  expect(periodSummariesFor(power, METRICS)).not.toContain('sum')
  expect(toDefinition(power, METRICS)).toMatchObject({ period_summary: 'max' })
  for (const lines of [[series('distance_km')], [series('power_5s_w', 'count')], MIXED]) {
    expect(define({ ...week, series: lines })).toMatchObject({ period_summary: 'sum' })
  }
})

test('a choice for periods that is not shown does not count', () => {
  const chosen: Partial<GraphForm> = { series: [series('distance_km', 'sum')], periodSummary: 'count' }
  expect(define(chosen)).toMatchObject({ ...TIME, period_summary: 'sum' })
  expect(define({ ...chosen, granularityConfigurable: true })).toMatchObject({ period_summary: 'count' })
})

test('a range only with the average of one metric', () => {
  const bandOf = (over: Partial<GraphForm>) => {
    const line = form(over)
    return [canHaveBand(line, line.series[0], METRICS), (toDefinition(line, METRICS) as { series: { band: boolean }[] }).series[0].band]
  }
  expect(bandOf({ series: [series('temperature_c', 'mean', true)] })).toEqual([true, true])
  for (const summary of ['sum', 'max', 'min', 'count'] as const) {
    expect(bandOf({ series: [series('distance_km', summary, true)] })).toEqual([false, false])
  }
  expect(bandOf({ series: [series('tss', 'mean', true), series('distance_km', 'mean', true, 1)] })).toEqual([false, false])
  // The lowest and highest ride of a week say nothing about its sum.
  expect(bandOf({ series: [series('tss', 'mean', true)], granularity: 'week', periodSummary: 'sum' })).toEqual([false, false])
})

test('comparing is for one metric, and a compared graph takes no second one', () => {
  const compare = [{ id: 0, amount: '1', unit: 'year' as const }]
  expect(define({ series: [series('tss')], compare })).toMatchObject({ compare: [{ amount: 1, unit: 'year' }] })
  expect(canAddMetric(form({ series: [series('tss')], compare }))).toBe(false)
  expect(canCompare(form({ series: MIXED }))).toBe(false)
  expect(define({ series: MIXED, compare })).toMatchObject({ compare: [] })
})

test('no more than four metrics', () => {
  const lines = [0, 1, 2, 3].map((id) => series('tss', 'mean', false, id))
  for (const type of ['line', 'bar_total'] as const) {
    expect(canAddMetric(form({ type, series: lines.slice(0, 3) }))).toBe(true)
    expect(canAddMetric(form({ type, series: lines }))).toBe(false)
  }
})

test.each(['', '0', '101', '1.5', '-1'])('going back "%s" is left out of the preview', (amount) => {
  expect(define({ series: [series('tss')], compare: [{ id: 0, amount, unit: 'week' }] })).toMatchObject({ compare: [] })
})

test('a questionnaire metric is never in a definition', () => {
  expect(define({ series: [series('sleep_hours')] })).toBeNull()
})

const period = (id: number, amount: string, unit: 'day' | 'week' | 'month' | 'year') => ({ id, amount, unit })

test('a new period is the first year back that is not used, also when it is written in months', () => {
  expect(newCompare([], 0)).toEqual(period(0, '1', 'year'))
  expect(newCompare([period(0, '1', 'year')], 1)).toEqual(period(1, '2', 'year'))
  expect(newCompare([period(0, '12', 'month'), period(1, '3', 'year'), period(2, '2', 'year')], 3)).toEqual(period(3, '4', 'year'))
})

test('a period that always gives the same dates as an earlier one is found, and not saved', () => {
  const compare = [period(0, '1', 'year'), period(1, '12', 'month'), period(2, '1', 'week'), period(3, '7', 'day')]
  expect(compare.map((c) => repeats(compare, c))).toEqual([-1, 0, -1, 2])
  expect(define({ series: [series('tss')], compare })).toMatchObject({ compare: [{ amount: 1, unit: 'year' }, { amount: 1, unit: 'week' }] })
  // Which dates these give depends on the month. Empty lines aren't the same period.
  const others = [period(0, '1', 'month'), period(1, '30', 'day'), period(2, '', 'day'), period(3, '', 'day')]
  expect(others.map((c) => repeats(others, c))).toEqual([-1, -1, -1, -1])
})

test('equal periods really give equal dates, also around 29 February', () => {
  for (const start of ['2024-02-29', '2024-03-31', '2023-12-31']) {
    const dates = { start, end: '2024-04-30' }
    expect(earlierRange(dates, 12, 'month')).toEqual(earlierRange(dates, 1, 'year'))
    expect(earlierRange(dates, 7, 'day')).toEqual(earlierRange(dates, 1, 'week'))
  }
})

test('periods that do not count do not block a second metric', () => {
  const compare = [period(0, '1', 'year')]
  expect(canAddMetric(form({ series: MIXED, compare }))).toBe(true)
  expect(canAddMetric(form({ series: MIXED.slice(0, 1), compare }))).toBe(false)
})

// --- Editing a saved graph

type LineGraph = Extract<GraphDefinition, { type: 'line' }>
const day = (metric: string, day_summary: string, band?: boolean) =>
  ({ metric, day_summary, ...(band !== undefined && { band }) }) as LineGraph['series'][number]
const time = (granularity: 'day' | 'week' | 'month' | 'year', period_summary: 'sum' | 'mean' | 'max' | 'count', granularity_configurable = false) =>
  ({ granularity, period_summary, granularity_configurable })
const line = (over: Partial<LineGraph>): LineGraph => ({
  type: 'line', series: [day('tss', 'mean', false)], ...time('week', 'mean'), compare: [], ...over,
})
const SAVED: [string, GraphDefinition][] = [
  ['a line', line({})],
  ['four metrics', line({ series: ['tss', 'distance_km', 'power_5s_w', 'power_5s_wkg'].map((m) => day(m, 'max', false)), ...time('month', 'max') })],
  ['a range', line({ series: [day('temperature_c', 'mean', true)] })],
  ['a range of single days, with a sum that is not used', line({ series: [day('tss', 'mean', true)], ...time('day', 'sum') })],
  ['compared periods', line({ compare: [{ amount: 1, unit: 'year' }, { amount: 6, unit: 'week' }] })],
  ['days counted per period', line({ series: [day('tss', 'sum', false)], ...time('year', 'count') })],
  ['a count, summed', line({ series: [day('power_5s_w', 'count', false)], ...time('week', 'sum') })],
  ['single days with another way to combine them', line({ series: [day('distance_km', 'sum', false)], ...time('day', 'max') })],
  ['a configurable granularity', line({ series: [day('distance_km', 'sum', false)], ...time('day', 'max', true) })],
  ['a bar total', { type: 'bar_total', series: [{ metric: 'power_5s_w', summary: 'top3' }, { metric: 'distance_km', summary: 'sum' }] }],
  ['bars over time', { type: 'bar_time', series: day('distance_km', 'sum'), ...time('month', 'mean', true) }],
  ...[0, 12.5, 100].map((threshold_pct): [string, GraphDefinition] => [
    `a scatter with ${threshold_pct}%`,
    { type: 'scatter', series: day('tss', 'sum'), ...time('day', 'sum', true), threshold_pct, threshold_configurable: true },
  ]),
]

test.each(SAVED)('opening and saving again changes nothing: %s', (_, saved) => {
  const opened = toForm(saved, METRICS)
  expect(toDefinition(opened, METRICS)).toEqual(saved)
  expect(leftOut(saved, opened, METRICS)).toEqual([])
})

test('a graph that combines days as usual keeps following its first metric', () => {
  const opened = toForm(line({ series: [day('distance_km', 'sum', false)], ...time('week', 'sum') }), METRICS)
  expect(toDefinition({ ...opened, series: [series('distance_km', 'max')] }, METRICS)).toMatchObject({ period_summary: 'max' })
})

test('a questionnaire metric is left out, and that is said', () => {
  const saved = line({ series: [day('sleep_hours', 'sum', false), day('intensity_factor', 'mean', false)], ...time('week', 'sum') })
  const opened = toForm(saved, METRICS)
  expect(toDefinition(opened, METRICS)).toMatchObject({ series: [{ metric: 'intensity_factor' }], period_summary: 'mean' })
  expect(leftOut(saved, opened, METRICS)).toEqual([
    'Sleep hours will be left out when you save: questionnaire metrics are not available yet.',
    "The days of a period can't be combined by Sum any more: the metrics that are left don't add up.",
  ])
  // Alone, there is nothing left to save until another metric is chosen.
  const alone = line({ series: [day('stress_level', 'mean', false)] })
  expect(toDefinition(toForm(alone, METRICS), METRICS)).toBeNull()
  expect(toForm(alone, METRICS).series).toEqual([series('')])
  expect(leftOut(alone, toForm(alone, METRICS), METRICS)).toHaveLength(1)
})

test('a range that the form can not keep is said, until a change makes room for it', () => {
  const two = line({ series: [day('tss', 'mean', true), day('distance_km', 'mean', false)] })
  const opened = toForm(two, METRICS)
  expect(leftOut(two, opened, METRICS)).toEqual([expect.stringMatching(/^The range of TSS will be left out/)])
  expect(leftOut(two, { ...opened, series: opened.series.slice(0, 1) }, METRICS)).toEqual([])
  const summed = line({ series: [day('tss', 'mean', true)], ...time('week', 'sum') })
  expect(leftOut(summed, toForm(summed, METRICS), METRICS)).toHaveLength(1)
  expect(leftOut(summed, { ...toForm(summed, METRICS), periodSummary: 'max' }, METRICS)).toEqual([])
})

test('the same period twice stays in the form, where it is refused at its row', () => {
  const opened = toForm(line({ compare: [{ amount: 1, unit: 'year' }, { amount: 12, unit: 'month' }] }), METRICS)
  expect(opened.compare).toHaveLength(2)
  expect(repeats(opened.compare, opened.compare[1])).toBe(0)
})
