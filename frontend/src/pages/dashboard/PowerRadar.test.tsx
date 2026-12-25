import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { SummaryRequest, SummaryResult } from '../../api'
import { result } from '../../test/chartData'
import { ACCOUNTS, fakeApi } from '../../test/fakeApi'

// jsdom can't lay out a drawing, so ECharts is replaced and only what it is told is checked.
const chart = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn(), dispatchAction: vi.fn(), on: vi.fn() }
vi.mock('echarts/core', () => ({ init: () => chart, use: vi.fn() }))

const { openApp } = await import('../../test/openApp')

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  localStorage.setItem(`velodrome.dates.${ACCOUNTS.coach.user_id}`, JSON.stringify({ start: '2024-03-01', end: '2024-03-31' }))
  localStorage.setItem(`velodrome.charts.${ACCOUNTS.coach.user_id}`, JSON.stringify(['peak-power']))
})

/** In W/kg Ada (1) has 4.5, Cleo (3) nothing and Dan (4) exactly 4, everywhere. In W: 450, 200 and 90. */
const powers = ({ start_date, rider_ids, series }: SummaryRequest): SummaryResult => ({
  periods: [start_date],
  results: rider_ids.flatMap((id) =>
    series.map(({ metric }, i) =>
      result(id, i, [metric.endsWith('_wkg') ? ({ 1: 4.5, 4: 4 }[id] ?? null) : ({ 1: 450, 3: 200 }[id] ?? 90)]),
    ),
  ),
})

async function open(api = fakeApi({ summary: powers })) {
  await openApp({ api })
  await screen.findByText('5 riders')
  return api
}

const card = () => within(screen.getByRole('region', { name: 'Absolute/Relative Peak Power' }))
const table = () => within(card().getByRole('table'))
const row = (name: RegExp) =>
  within(table().getByRole('row', { name })).getAllByRole('cell').map((cell) => cell.textContent)
const order = () => table().getAllByRole('rowheader').slice(1).map((cell) => cell.textContent)
const drawn = () => (chart.setOption.mock.lastCall![0].series as { name: string }[]).map((s) => s.name)

test('one request has the 10 durations in both units, and the radar has the five levels and every rider', async () => {
  const api = await open()
  expect(await card().findByRole('img')).toBeInTheDocument()
  expect(api.summaries).toHaveLength(1)
  expect(api.summaries[0]).toMatchObject({ granularity: 'range', rider_ids: [1, 3, 4] })
  const metrics = api.summaries[0].series.map((s) => s.metric)
  expect(metrics).toHaveLength(20)
  expect(metrics.slice(-2)).toEqual(['power_180min_w', 'power_180min_wkg'])
  // The chart's element is there a moment before ECharts is told what to draw.
  await waitFor(() => expect(chart.setOption).toHaveBeenCalled())
  expect(drawn()).toEqual(['90th', '75th', '50th', '25th', '10th', 'Ada', 'Cleo', 'Dan'])
})

test('the table says without colour which values are above the chosen percentile', async () => {
  await open()
  await card().findByRole('table')
  expect(row(/^75th percentile/)[0]).toBe('4.00')
  expect(row(/^Ada/)).toEqual(Array(10).fill('▲ 4.50 above'))
  expect(row(/^Dan/)[0]).toBe('4.00') // on the level, not above it
  expect(row(/^Cleo/)[0]).toBe('–No data')
  await userEvent.click(card().getByRole('button', { name: '50th' }))
  expect(row(/^50th percentile/)[0]).toBe('3.00')
  expect(row(/^Dan/)[0]).toBe('▲ 4.00 above')
})

test('W and W/kg change the radar and the table, without a new request', async () => {
  const api = await open()
  await card().findByRole('table')
  await userEvent.click(card().getByRole('button', { name: 'Settings' }))
  await userEvent.selectOptions(card().getByLabelText('Power'), 'W')
  expect(row(/^75th percentile/)[0]).toBe('400')
  expect(row(/^Ada/)[0]).toBe('▲ 450 above')
  // Cleo: 200 of 500 W
  await waitFor(() => expect(chart.setOption.mock.lastCall![0].series.at(-2).data[0]).toEqual([0.4, 0]))
  expect(api.summaries).toHaveLength(1)
})

test('a column sorts from the best, then from the lowest, and riders without a value stay last', async () => {
  await open()
  await card().findByRole('table')
  expect(order()).toEqual(['Ada', 'Cleo', 'Dan'])
  const sort = table().getByRole('button', { name: '20 min' })
  await userEvent.click(sort)
  expect(order()).toEqual(['Ada', 'Dan', 'Cleo'])
  expect(table().getByRole('columnheader', { name: '20 min' })).toHaveAttribute('aria-sort', 'descending')
  await userEvent.click(sort)
  expect(order()).toEqual(['Dan', 'Ada', 'Cleo'])
  await userEvent.click(table().getByRole('button', { name: 'Cyclist' }))
  expect(order()).toEqual(['Ada', 'Cleo', 'Dan'])
})

test('without the benchmark levels the card shows the error, and Try again loads them', async () => {
  const api = fakeApi({ summary: powers })
  api.fail('/api/power-benchmarks', 'The server had a problem.')
  await open(api)
  expect(await card().findByText('The server had a problem.')).toBeInTheDocument()
  await userEvent.click(card().getByRole('button', { name: 'Try again' }))
  expect(await card().findByRole('table')).toBeInTheDocument()
  expect(api.summaries).toHaveLength(1)
})

test('the riders that the power filter finds replace the others, and are above the same level in the table', async () => {
  // In W/kg only Ada (4.5) is above 4, the fake 75th percentile. Dan has exactly 4.
  await open(fakeApi({ summary: powers, found: [1] }))
  await userEvent.click(screen.getByRole('button', { name: 'Filter by power' }))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Percentile' }), '75th')
  await userEvent.click(screen.getByRole('button', { name: 'Filter' }))
  expect(await screen.findByText(/^Best 5 min above 4 W\/kg, the 75th percentile$/)).toBeInTheDocument()
  expect(order()).toEqual(['Ada'])
  expect(row(/^75th percentile/)[4]).toBe('4.00')
  expect(row(/^Ada/)[4]).toBe('▲ 4.50 above')
})
