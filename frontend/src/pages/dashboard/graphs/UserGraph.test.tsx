import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Graph, SummaryRequest, SummaryResult } from '../../../api'
import { result } from '../../../test/chartData'
import { ACCOUNTS, fakeApi, values } from '../../../test/fakeApi'

// jsdom can't lay out a drawing, so ECharts is replaced and only what it is told is checked.
const chart = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn(), dispatchAction: vi.fn(), on: vi.fn() }
vi.mock('echarts/core', () => ({ init: () => chart, use: vi.fn() }))

const { openApp } = await import('../../../test/openApp')

const DOWN = 'The database is not available.'
const COACH = ACCOUNTS.coach.user_id
const TIME = { granularity: 'day', period_summary: 'sum', granularity_configurable: false } as const
const graph = (graph_id: number, name: string, definition: Graph['definition']): Graph => ({ graph_id, name, definition })
const LINE = graph(1, 'Lines', {
  type: 'line', series: [{ metric: 'distance_km', day_summary: 'sum', band: false }], ...TIME, compare: [],
})
const BARS = graph(2, 'Bars', {
  type: 'bar_time', series: { metric: 'tss', day_summary: 'sum' }, ...TIME, granularity_configurable: true,
})
const DOTS = graph(3, 'Dots', {
  type: 'scatter', series: { metric: 'tss', day_summary: 'sum' }, ...TIME, threshold_pct: 20, threshold_configurable: true,
})
const COMPARED = graph(4, 'Compared', {
  type: 'line', series: [{ metric: 'distance_km', day_summary: 'sum', band: false }], ...TIME,
  compare: [{ amount: 1, unit: 'year' }],
})

const setShown = (ids: string[]) => localStorage.setItem(`velodrome.charts.${COACH}`, JSON.stringify(ids))
const stored = () => JSON.parse(localStorage.getItem(`velodrome.charts.${COACH}`)!)

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.setItem(`velodrome.dates.${COACH}`, JSON.stringify({ start: '2024-03-01', end: '2024-03-31' }))
})

type Api = ReturnType<typeof fakeApi>
const withGraphs = (summary: (request: SummaryRequest) => SummaryResult | Promise<SummaryResult> = values) =>
  fakeApi({ coachGraphs: [LINE, BARS, DOTS, COMPARED], summary })

/** Ada (1), Cleo (3) and Dan (4) are selected. */
async function open(shown: string[] | null, api: Api = withGraphs()) {
  cleanup()
  if (shown) setShown(shown)
  await openApp({ api })
  await screen.findByText('5 riders')
  return api
}

const card = (name: string) => within(screen.getByRole('region', { name }))
const cards = () => [...document.querySelectorAll('section[data-kind] h2')].map((title) => title.textContent)
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const settings = (name: string) => userEvent.click(card(name).getByRole('button', { name: 'Settings' }))
const drawn = () => chart.setOption.mock.lastCall![0].series as { name: string; data: (number | null)[] }[]

test('bars over time are about one cyclist, who can be changed, and so can the granularity', async () => {
  const api = await open(['graph-2'])
  await screen.findByRole('img', { name: 'Bars. Bar chart of Ada.' })
  await settings('Bars')
  await userEvent.selectOptions(card('Bars').getByLabelText('Select Cyclist'), 'Cleo')
  await screen.findByRole('img', { name: 'Bars. Bar chart of Cleo.' })
  for (const period of ['week', 'month', 'year']) {
    if (!card('Bars').queryByLabelText('Granularity')) await settings('Bars')
    await userEvent.selectOptions(card('Bars').getByLabelText('Granularity'), period)
    await screen.findByRole('img', { name: 'Bars. Bar chart of Cleo.' })
  }
  expect(api.summaries.map((r) => [r.rider_ids, r.granularity])).toEqual([
    [[1], 'day'], [[3], 'day'], [[3], 'week'], [[3], 'month'], [[3], 'year'],
  ])
  // Only for this visit: the graph starts as it was made.
  await open(null, api)
  await waitFor(() => expect(api.summaries.at(-1)).toMatchObject({ rider_ids: [1], granularity: 'day' }))
})

test('a graph that is not configurable has no such settings', async () => {
  await open(['graph-1'])
  await screen.findByRole('img', { name: 'Lines. Line chart of Ada, Cleo, Dan.' })
  await settings('Lines')
  expect(card('Lines').queryByLabelText('Granularity')).not.toBeInTheDocument()
  expect(card('Lines').queryByLabelText('Select Cyclist')).not.toBeInTheDocument()
})

test('a scatter shows the points above its threshold, and moving it asks for nothing', async () => {
  const api = await open(['graph-3'], withGraphs(({ rider_ids }) => ({
    periods: ['2024-03-01', '2024-03-02', '2024-03-03'],
    results: rider_ids.map((id) => result(id, 0, [0, 80, 100])),
  })))
  await screen.findByRole('img', { name: 'Dots. Scatter chart of Ada, Cleo, Dan.' })
  await waitFor(() => expect(drawn()[0].data).toEqual([null, 80, 100]))
  await settings('Dots')
  const threshold = card('Dots').getByLabelText('Keep highest results')
  fireEvent.change(threshold, { target: { value: '0' } })
  await waitFor(() => expect(drawn()[0].data).toEqual([null, null, 100]))
  fireEvent.change(threshold, { target: { value: '100' } })
  await waitFor(() => expect(drawn()[0].data).toEqual([0, 80, 100]))
  expect(api.summaries).toHaveLength(1)
})

test('a compared graph asks once for each range, and has a line for each', async () => {
  const api = await open(['graph-4'])
  await screen.findByRole('img', { name: 'Compared. Line chart of Ada: Chosen dates, 1 year earlier.' })
  expect(api.summaries.map((r) => [r.start_date, r.end_date, r.rider_ids])).toEqual([
    ['2024-03-01', '2024-03-31', [1]], ['2023-03-01', '2023-03-31', [1]],
  ])
  expect(card('Compared').getByText('1 year earlier: 01/03/2023 to 31/03/2023')).toBeInTheDocument()
  const legend = within(card('Compared').getByRole('list', { name: 'Periods' }))
  await userEvent.click(legend.getByRole('button', { name: 'Chosen dates' }))
  await waitFor(() => expect(drawn().map((s) => s.name)).toEqual(['1 year earlier']))
})

test('when one of the ranges fails the card says so, and Try again loads them all', async () => {
  let isDown = true
  await open(['graph-4'], withGraphs((request) => {
    if (isDown && request.start_date === '2023-03-01') throw new Error(DOWN)
    return values(request)
  }))
  expect(await card('Compared').findByRole('alert')).toHaveTextContent(DOWN)
  isDown = false
  await userEvent.click(card('Compared').getByRole('button', { name: 'Try again' }))
  expect(await card('Compared').findByRole('img')).toBeInTheDocument()
})

test('a graph waits for the metrics, and Try again loads them', async () => {
  const api = withGraphs()
  api.fail('/api/metrics', DOWN)
  await open(['graph-1'], api)
  expect(await card('Lines').findByRole('alert')).toHaveTextContent(DOWN)
  expect(api.summaries).toEqual([])
  await userEvent.click(card('Lines').getByRole('button', { name: 'Try again' }))
  expect(await card('Lines').findByRole('img')).toBeInTheDocument()
})

test('a graph that no longer exists is skipped', async () => {
  await open(['graph-9', 'graph-1'])
  await waitFor(() => expect(cards()).toEqual(['Lines']))
  await open(['graph-9'])
  expect(await screen.findByText('Select a graph')).toBeInTheDocument()
})

test('graphs stay on the page and in its list when loading them fails', async () => {
  const api = withGraphs()
  api.fail('/api/graphs', DOWN)
  await open(['graph-1', 'climb-trend'], api)
  expect(await card('My graph').findByRole('alert')).toHaveTextContent(DOWN)
  await click('Configure')
  await click('Climb Trend')
  expect(stored()).toEqual(['graph-1'])
  expect(screen.getByRole('button', { name: 'New graph' })).toBeDisabled()
  await userEvent.click(card('My graph').getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(cards()).toEqual(['Lines']))
})

test('stored lists from before there were graphs still work', async () => {
  await open(['climb-trend', 'peak-power'])
  expect(cards()).toEqual(['Climb Trend', 'Absolute/Relative Peak Power'])
})

// --- Saved views

async function saveView(name: string) {
  await click('Save current view')
  await userEvent.type(screen.getByRole('textbox', { name: 'Name of the new view' }), `${name}{Enter}`)
  await screen.findByRole('button', { name, pressed: true })
}

test('a view keeps its graphs, in their place, and opens them again', async () => {
  const api = await open(['graph-1', 'climb-trend', 'graph-3'])
  await click('Configure')
  await saveView('Mine')
  const [view] = api.storedViews()
  expect(view.shown).toEqual([{ graph_id: 1 }, { basic: 'climb-trend' }, { graph_id: 3 }])
  expect(view.available).toHaveLength(21 + 4)
  await click('Lines')
  expect(screen.getByRole('button', { name: 'Update view' })).toBeInTheDocument()
  await click('Mine')
  await click('Mine')
  expect(cards()).toEqual(['Lines', 'Climb Trend', 'Dots'])
  expect(screen.queryByRole('button', { name: 'Update view' })).not.toBeInTheDocument()
})

test('updating a view while the graphs can not be loaded keeps them in it', async () => {
  const api = await open(['graph-1', 'climb-trend'])
  await click('Configure')
  await saveView('Mine')
  api.fail('/api/graphs', DOWN)
  await open(null, api)
  await click('Configure')
  expect(screen.queryByRole('button', { name: 'Update view' })).not.toBeInTheDocument()
  const save = screen.getByRole('button', { name: 'Save current view' }) // it would miss graphs
  expect(save).toHaveAttribute('aria-disabled', 'true')
  expect(save).toHaveAccessibleDescription('A new view can be saved once My Graphs has loaded.')
  await click('Climb Trend')
  await click('Update view')
  await waitFor(() => expect(api.storedViews()[0].shown).toEqual([{ graph_id: 1 }]))
  expect(api.storedViews()[0].available).toHaveLength(21 + 4)
})

test('while the graphs load, "Save current view" does nothing and says why, out of sight', async () => {
  const api = withGraphs()
  const respond = api.fetch.getMockImplementation()!
  let finish = () => {}
  const loaded = new Promise<void>((resolve) => (finish = resolve))
  api.fetch.mockImplementation(async (path, init) => {
    if (path === '/api/graphs') await loaded
    return respond(path, init)
  })
  await open([], api)
  await click('Configure')
  const save = screen.getByRole('button', { name: 'Save current view' })
  save.focus()
  expect(save).toHaveFocus()
  expect(save).toHaveAccessibleDescription('My Graphs is still loading.')
  expect(screen.getByText('My Graphs is still loading.')).toHaveClass('visually-hidden')
  await userEvent.click(save)
  expect(screen.queryByLabelText('Name of the new view')).not.toBeInTheDocument()
  finish()
  await waitFor(() => expect(save).not.toHaveAttribute('aria-disabled'))
  expect(save).not.toHaveAccessibleDescription()
  await userEvent.click(save)
  expect(screen.getByLabelText('Name of the new view')).toBeInTheDocument()
})

// --- The questionnaire charts, which wait for #40

const SLEEP = 'Sleep hours · Not available yet'

test('the nine questionnaire charts are listed, but can not be switched on', async () => {
  await open(['climb-trend'])
  await click('Configure')
  const off = screen.getAllByRole('button', { name: / · Not available yet$/ })
  expect(off).toHaveLength(9)
  for (const chip of off) {
    expect(chip).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(chip)
  }
  expect(cards()).toEqual(['Climb Trend'])
})

test('one that is already on can be switched off, and then stays off', async () => {
  await open(['sleep-hours'])
  await click('Configure')
  const chip = screen.getByRole('button', { name: SLEEP })
  expect(chip).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(chip)
  expect(stored()).toEqual([])
  await userEvent.click(chip)
  expect(stored()).toEqual([])
})

test('a view that holds one opens, and saving it again keeps it', async () => {
  const api = await open(['sleep-hours', 'climb-trend'])
  await click('Configure')
  await saveView('Sleep')
  await open(['distance-trend'], api)
  await click('Configure')
  await click('Sleep')
  await click('Sleep')
  expect(screen.getByRole('heading', { name: 'Sleep hours' })).toBeInTheDocument()
  await click('Climb Trend')
  await click('Update view')
  await waitFor(() => expect(api.storedViews()[0].shown).toEqual([{ basic: 'sleep-hours' }]))
})

// --- What is off in the legend

const METRIC_LINES = graph(5, 'Metrics', {
  type: 'line',
  series: [{ metric: 'distance_km', day_summary: 'sum', band: false }, { metric: 'tss', day_summary: 'sum', band: false }],
  ...TIME, granularity_configurable: true, compare: [],
})

test('a metric that is off stays off with another granularity or cyclist', async () => {
  const api = fakeApi({ coachGraphs: [METRIC_LINES], summary: values })
  await open(['graph-5'], api)
  await card('Metrics').findByRole('img')
  const isShown = (name: string) =>
    card('Metrics').getByRole('button', { name: new RegExp(`^${name}`) }).getAttribute('aria-pressed') === 'true'
  await userEvent.click(card('Metrics').getByRole('button', { name: /^TSS/ }))
  const change = async (label: string, value: string) => {
    if (!card('Metrics').queryByLabelText(label)) await settings('Metrics')
    const asked = api.summaries.length
    await userEvent.selectOptions(card('Metrics').getByLabelText(label), value)
    await waitFor(() => expect(api.summaries.length).toBeGreaterThan(asked))
    await card('Metrics').findByRole('img')
    expect([isShown('Distance'), isShown('TSS')]).toEqual([true, false])
    await waitFor(() => expect(drawn().map((s) => s.name)).toEqual(['Distance (sum)']))
  }
  await change('Granularity', 'week')
  await change('Select Cyclist', 'Cleo')
})

test('a saved graph with the same period twice is still drawn', async () => {
  const errors = vi.spyOn(console, 'error')
  const twice = graph(6, 'Twice', { ...COMPARED.definition, compare: [{ amount: 1, unit: 'year' }, { amount: 1, unit: 'year' }] } as Graph['definition'])
  await open(['graph-6'], fakeApi({ coachGraphs: [twice], summary: values }))
  await card('Twice').findByRole('img')
  expect(card('Twice').getAllByText('1 year earlier: 01/03/2023 to 31/03/2023')).toHaveLength(1)
  expect(errors).not.toHaveBeenCalled()
  errors.mockRestore()
})
