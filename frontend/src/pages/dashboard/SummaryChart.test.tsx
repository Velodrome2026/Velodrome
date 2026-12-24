import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { SummaryRequest, SummaryResult } from '../../api'
import { result } from '../../test/chartData'
import { ACCOUNTS, fakeApi, values } from '../../test/fakeApi'
import type { ChartId } from './charts'

// jsdom can't lay out a drawing, so ECharts is replaced and only what it is told is checked.
const chart = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn(), dispatchAction: vi.fn(), on: vi.fn() }
const init = vi.fn(() => chart)
vi.mock('echarts/core', () => ({ init: () => init(), use: vi.fn() }))

const { openApp } = await import('../../test/openApp')

const MARCH = { start: '2024-03-01', end: '2024-03-31' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  localStorage.setItem(`velodrome.dates.${ACCOUNTS.coach.user_id}`, JSON.stringify(MARCH))
})

/** The Dashboard with these charts. Ada (1), Cleo (3) and Dan (4) are selected. */
async function open(charts: ChartId[], summary: (request: SummaryRequest) => SummaryResult | Promise<SummaryResult> = values) {
  localStorage.setItem(`velodrome.charts.${ACCOUNTS.coach.user_id}`, JSON.stringify(charts))
  const api = await openApp({ api: fakeApi({ summary }) })
  await screen.findByText('5 riders')
  return api
}

const card = (name: string) => within(screen.getByRole('region', { name }))
/** The chart's element is there a moment before ECharts is told what to draw. */
async function isDrawn(name: string) {
  await card(name).findByRole('img')
  await waitFor(() => expect(chart.setOption).toHaveBeenCalled())
}
const clickRider = (name: string) =>
  userEvent.click(
    within(screen.getByRole('complementary', { name: 'Cyclists' })).getByRole('button', { name: new RegExp(`^${name}`) }),
  )
const drawn = () => chart.setOption.mock.lastCall![0].series as { name: string; data: { value: number | null }[] }[]
const legend = () => card('Climb Trend').getAllByRole('listitem').map((item) => item.textContent)

async function lastWeeks() {
  await userEvent.click(screen.getByRole('button', { name: 'Configure' }))
  await userEvent.click(screen.getByRole('button', { name: 'Weeks back' }))
}

/** Requests that wait. `answer(0)` answers the first one. */
function waiting() {
  const resolvers: (() => void)[] = []
  return {
    summary: (request: SummaryRequest) =>
      new Promise<SummaryResult>((resolve) => resolvers.push(() => resolve(values(request)))),
    answer: async (i: number) => {
      await waitFor(() => expect(resolvers.length).toBeGreaterThan(i)) // the request may not have started yet
      await act(async () => resolvers[i]())
    },
  }
}

const plain = { band: false, top: 0 }
const daily = (duration: '5s' | '1min' | '5min' | '20min'): Partial<SummaryRequest> => ({
  granularity: 'day',
  series: [
    { metric: `power_${duration}_w`, day_summary: 'max', ...plain },
    { metric: `power_${duration}_wkg`, day_summary: 'max', ...plain },
    { metric: 'ride_weight_kg', day_summary: 'mean', ...plain },
  ],
})
test.each<[ChartId, string, Partial<SummaryRequest>]>([
  ['trainings-total', 'Trainings Total', {
    granularity: 'range',
    series: [
      { metric: 'distance_km', day_summary: 'sum', ...plain },
      { metric: 'elevation_gain_m', day_summary: 'max', ...plain },
      { metric: 'tss', day_summary: 'max', ...plain },
    ],
  }],
  ['average-ride-temperature', 'Average Ride Temperature', {
    granularity: 'day',
    series: [{ metric: 'temperature_c', day_summary: 'mean', band: true, top: 0 }],
  }],
  ['climb-trend', 'Climb Trend', {
    granularity: 'day',
    series: [{ metric: 'elevation_gain_m', day_summary: 'sum', ...plain }],
  }],
  ['distance-trend', 'Distance Trend', {
    granularity: 'day',
    series: [{ metric: 'distance_km', day_summary: 'sum', ...plain }],
  }],
  ['tss-weekly-average', 'TSS Weekly Average', {
    granularity: 'week',
    series: [{ metric: 'tss', day_summary: 'mean', ...plain }],
  }],
  ['best-powers', 'Best Powers', {
    granularity: 'range',
    series: [
      { metric: 'power_5s_w', day_summary: 'max', ...plain },
      { metric: 'power_5s_wkg', day_summary: 'max', ...plain },
      { metric: 'power_1min_w', day_summary: 'max', ...plain },
      { metric: 'power_1min_wkg', day_summary: 'max', ...plain },
      { metric: 'power_5min_w', day_summary: 'max', ...plain },
      { metric: 'power_5min_wkg', day_summary: 'max', ...plain },
      { metric: 'power_20min_w', day_summary: 'max', ...plain },
      { metric: 'power_20min_wkg', day_summary: 'max', ...plain },
    ],
  }],
  ['power-5s', 'Power 5s Sprint', daily('5s')],
  ['power-1min', 'Power 60s Surge', daily('1min')],
  ['power-5min', 'Power 5min', daily('5min')],
  ['power-20min', 'Power 20min', daily('20min')],
])('%s asks for the chosen riders and dates, and is drawn', async (id, name, request) => {
  const api = await open([id])
  expect(await card(name).findByRole('img')).toBeInTheDocument()
  expect(api.summaries).toEqual([{ start_date: MARCH.start, end_date: MARCH.end, rider_ids: [1, 3, 4], ...request }])
})

test('a week without rides is a gap in TSS Weekly Average', async () => {
  await open(['tss-weekly-average'], ({ rider_ids }) => ({
    periods: ['2024-03-25', '2024-04-01', '2024-04-08'],
    results: rider_ids.map((id) => result(id, 0, [80, null, 90])),
  }))
  await isDrawn('TSS Weekly Average')
  expect(drawn()[0].data.map((point) => point.value)).toEqual([80, null, 90])
})

test('a chart that is not built yet says so, and asks for nothing', async () => {
  const api = await open(['sleep-hours'])
  expect(card('Sleep hours').getByText('This chart is not ready yet')).toBeInTheDocument()
  expect(api.summaries).toEqual([])
})

test('a new rider loads while the chart stays', async () => {
  const { summary, answer } = waiting()
  const api = await open(['climb-trend'], summary)
  await answer(0)
  await clickRider('Eli')
  expect(legend()).toEqual(['Ada', 'Cleo', 'Dan', 'EliLoading'])
  expect(api.summaries.at(-1)!.rider_ids).toEqual([1, 3, 4, 5])
  await answer(1)
  expect(legend()).toEqual(['Ada', 'Cleo', 'Dan', 'Eli'])
  expect(init).toHaveBeenCalledOnce() // the same drawing, so the zoom stays
})

test('taking a rider away, bringing them back and changing the layout ask for nothing', async () => {
  const api = await open(['climb-trend'])
  await isDrawn('Climb Trend')
  await clickRider('Ada')
  expect(drawn().map((s) => s.name)).toEqual(['Cleo', 'Dan'])
  await clickRider('Ada')
  expect(drawn().map((s) => s.name)).toEqual(['Cleo', 'Dan', 'Ada'])
  await userEvent.click(screen.getByRole('button', { name: 'Configure' }))
  await userEvent.click(screen.getByRole('button', { name: 'Three charts per row' }))
  expect(api.summaries).toHaveLength(1)
})

test('other dates hide the old values, and a late answer for the old dates is ignored', async () => {
  const { summary, answer } = waiting()
  const api = await open(['climb-trend'], summary)
  await lastWeeks()
  await waitFor(() => expect(api.summaries).toHaveLength(2))
  await answer(0)
  expect(card('Climb Trend').queryByRole('img')).not.toBeInTheDocument()
  await answer(1)
  expect(card('Climb Trend').getByRole('img')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Date range' }))
  expect(api.summaries).toHaveLength(2) // the same days, chosen another way
})

test('an error stays in its own card, and Try again loads it', async () => {
  let isDown = true
  await open(['climb-trend', 'distance-trend'], (request) => {
    if (isDown && request.series[0].metric === 'distance_km') throw new Error('The database is not available.')
    return values(request)
  })
  expect(await card('Distance Trend').findByText('The database is not available.')).toBeInTheDocument()
  expect(await card('Climb Trend').findByRole('img')).toBeInTheDocument()
  isDown = false
  await userEvent.click(card('Distance Trend').getByRole('button', { name: 'Try again' }))
  expect(await card('Distance Trend').findByRole('img')).toBeInTheDocument()
})

test('an error about a new rider goes away with that rider', async () => {
  await open(['climb-trend'], (request) => {
    if (request.rider_ids.includes(5)) throw new Error('The database is not available.')
    return values(request)
  })
  await clickRider('Eli')
  expect(await card('Climb Trend').findByText('The database is not available.')).toBeInTheDocument()
  await clickRider('Eli')
  expect(card('Climb Trend').getByRole('img')).toBeInTheDocument()
})

test('a roster that fails to load does not leave the charts loading', async () => {
  const api = await open(['climb-trend'])
  api.fail('/api/riders', 'The database is not available.')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Season' }), '2024')
  expect(await screen.findByText('Select a cyclist')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' })) // one error, in the Cyclists panel
  expect(await card('Climb Trend').findByRole('img')).toBeInTheDocument()
  expect(api.summaries.at(-1)!.rider_ids).toEqual([4]) // Dan is on both rosters
})

/** Every series has its own value: 0, 1, 2 and so on, in the order of the request. */
const numbered = ({ start_date, rider_ids, series }: SummaryRequest): SummaryResult => ({
  periods: [start_date],
  results: rider_ids.flatMap((id) => series.map((_, i) => result(id, i, [i]))),
})
const drawnValues = () =>
  drawn()
    .filter((s) => s.name === 'Ada')
    .map((s) => s.data.map((point) => (typeof point === 'object' ? point?.value : point)))

async function chooseWatts(name: string) {
  await userEvent.click(card(name).getByRole('button', { name: 'Settings' }))
  await userEvent.selectOptions(screen.getByLabelText('Power'), 'W')
}

test('daily power starts in W/kg with the weight as dots; W has no weight and asks for nothing', async () => {
  const api = await open(['power-5s'], numbered)
  await isDrawn('Power 5s Sprint')
  expect(card('Power 5s Sprint').getByText('Best of each day · W/kg')).toBeInTheDocument()
  expect(drawnValues()).toEqual([[1], [2]])
  await chooseWatts('Power 5s Sprint')
  expect(card('Power 5s Sprint').getByText('Best of each day · W')).toBeInTheDocument()
  expect(drawnValues()).toEqual([[0]])
  expect(api.summaries).toHaveLength(1)
})

test('Best Powers shows four bars per rider, in W/kg or in W', async () => {
  const api = await open(['best-powers'], numbered)
  await isDrawn('Best Powers')
  expect(drawnValues()).toEqual([[1, 3, 5, 7]])
  await chooseWatts('Best Powers')
  expect(drawnValues()).toEqual([[0, 2, 4, 6]])
  expect(api.summaries).toHaveLength(1)
})

test('a rider without a weight has no W/kg, but does have watts', async () => {
  await open(['power-20min'], ({ start_date, rider_ids }) => ({
    periods: [start_date],
    results: rider_ids.flatMap((id) => [result(id, 0, [350]), result(id, 1, [null]), result(id, 2, [null])]),
  }))
  expect(await card('Power 20min').findByText('No data')).toBeInTheDocument()
  await chooseWatts('Power 20min')
  expect(card('Power 20min').getByRole('img')).toBeInTheDocument()
})
