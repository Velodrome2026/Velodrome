import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Graph } from '../../../api'
import { ACCOUNTS, fakeApi, METRICS, values } from '../../../test/fakeApi'

// jsdom can't lay out a drawing, so ECharts is replaced and only what it is told is checked.
const chart = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn(), dispatchAction: vi.fn(), on: vi.fn() }
vi.mock('echarts/core', () => ({ init: () => chart, use: vi.fn() }))

const { openApp } = await import('../../../test/openApp')

const DOWN = 'The database is not available.'
const CLIMB: Graph = {
  graph_id: 1,
  name: 'My climbs',
  definition: {
    type: 'line',
    series: [{ metric: 'elevation_gain_m', day_summary: 'sum', band: false }],
    granularity: 'week',
    period_summary: 'sum',
    granularity_configurable: false,
    compare: [],
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.setItem(`velodrome.dates.${ACCOUNTS.coach.user_id}`, JSON.stringify({ start: '2024-03-01', end: '2024-03-31' }))
  localStorage.setItem(`velodrome.charts.${ACCOUNTS.coach.user_id}`, '[]')
})

type Api = ReturnType<typeof fakeApi>

/** The Dashboard with the panel open. Ada (1), Cleo (3) and Dan (4) are selected. */
async function openPage(api: Api = fakeApi({ summary: values })) {
  cleanup()
  await openApp({ api })
  await screen.findByText('5 riders')
  await userEvent.click(screen.getByText('Configure'))
  await waitFor(() => expect(newGraphButton()).toBeEnabled())
  return api
}

const newGraphButton = () => screen.getByRole('button', { name: 'New graph' })
const dialog = () => within(screen.getByRole('dialog', { name: 'New graph' }))
const isClosed = () => expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

async function openBuilder() {
  await userEvent.click(newGraphButton())
  await dialog().findByLabelText('Name')
}

async function open(api?: Api) {
  const opened = await openPage(api)
  await openBuilder()
  return opened
}

const field = (name: string) => dialog().getByLabelText(name)
const button = (name: string | RegExp) => dialog().getByRole('button', { name })
const click = (name: string | RegExp) => userEvent.click(button(name))
const choose = (name: string, value: string) => userEvent.selectOptions(field(name), value)
const typeName = (name: string) => fireEvent.change(field('Name'), { target: { value: name } })
const options = (name: string) => [...(field(name) as HTMLSelectElement).options].map((option) => option.text)
const tick = (name: RegExp) => userEvent.click(dialog().getByRole('checkbox', { name }))
const ownChip = (name: string) => within(screen.getByRole('list', { name: 'My Graphs' })).getByRole('button', { name })
const cards = () => [...document.querySelectorAll('section[data-kind] h2')].map((title) => title.textContent)
const saved = (api: Api) => api.storedGraphs().map(({ name, definition }) => ({ name, definition }))

test('it opens empty, with four types and every metric, and the questionnaire can not be chosen', async () => {
  await open()
  await waitFor(() => expect(field('Name')).toHaveFocus())
  expect(within(dialog().getByRole('group', { name: 'Type of graph' })).getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Line', 'Bar total', 'Bar time', 'Scatter',
  ])
  expect(field('Metric')).toHaveValue('')
  expect(dialog().getByText('Choose a metric', { selector: 'p' })).toBeInTheDocument()
  const metrics = [...(field('Metric') as HTMLSelectElement).options].slice(1)
  expect(metrics).toHaveLength(METRICS.length)
  expect(metrics.filter((option) => option.disabled).map((option) => option.text)).toEqual([
    'Sleep hours [h] - Not available yet', 'Stress level - Not available yet',
  ])
})

test('the preview draws made-up values and asks for none', async () => {
  const api = await open()
  await choose('Metric', 'distance_km')
  expect(await dialog().findByRole('img', { name: 'New graph. Line chart of Rider A, Rider B, Rider C.' })).toBeInTheDocument()
  expect(dialog().getByText('Preview with made-up data')).toBeInTheDocument()
  expect(dialog().queryByRole('button', { name: 'Table, print and download' })).not.toBeInTheDocument()
  await click('Bar time')
  expect(await dialog().findByRole('img', { name: 'New graph. Bar chart of Rider A.' })).toBeInTheDocument()
  expect(api.summaries).toEqual([])
})

test('a saved graph is switched on at the top, drawn with real values, and still there after a reload', async () => {
  localStorage.setItem(`velodrome.charts.${ACCOUNTS.coach.user_id}`, '["climb-trend"]')
  const api = await open()
  typeName('  Weekly distance ')
  await choose('Metric', 'distance_km')
  await choose('Summary', 'sum')
  await click('Week')
  await click('Save graph')
  await waitFor(isClosed)
  expect(saved(api)).toEqual([{
    name: 'Weekly distance',
    definition: {
      type: 'line', series: [{ metric: 'distance_km', day_summary: 'sum', band: false }],
      granularity: 'week', period_summary: 'sum', granularity_configurable: false, compare: [],
    },
  }])
  for (const reload of [false, true]) {
    if (reload) await openPage(api)
    expect(ownChip('Weekly distance')).toHaveAttribute('aria-pressed', 'true')
    expect(cards()).toEqual(['Weekly distance', 'Climb Trend'])
    await screen.findByRole('img', { name: 'Weekly distance. Line chart of Ada, Cleo, Dan.' })
  }
  expect(api.summaries.find((r) => r.series[0].metric === 'distance_km')).toEqual({
    start_date: '2024-03-01', end_date: '2024-03-31', rider_ids: [1, 3, 4], granularity: 'week',
    series: [{ metric: 'distance_km', day_summary: 'sum', period_summary: 'sum', band: false, top: 0 }],
  })
})

test('bar total: four metrics, with Top 3', async () => {
  const api = await open()
  await click('Bar total')
  typeName('Totals')
  await choose('Metric', 'power_5s_w')
  expect(options('Summary')).toEqual(['Average', 'Maximum', 'Minimum', 'Count', 'Top 3'])
  await choose('Summary', 'top3')
  for (const n of [2, 3, 4]) {
    await click('Add metric')
    await choose(`Metric ${n}`, 'distance_km')
  }
  expect(options('Summary 4')).toEqual(['Sum', 'Average', 'Maximum', 'Minimum', 'Count', 'Top 3'])
  expect(button('Add metric')).toBeDisabled()
  await click('Remove metric 4')
  await click('Remove metric 3')
  await click('Save graph')
  await waitFor(isClosed)
  expect(saved(api)[0].definition).toEqual({
    type: 'bar_total', series: [{ metric: 'power_5s_w', summary: 'top3' }, { metric: 'distance_km', summary: 'mean' }],
  })
})

test('scatter: the threshold is saved, says what its ends mean, and can be configurable', async () => {
  const api = await open()
  await click('Scatter')
  typeName('Hard days')
  await choose('Metric', 'tss')
  const slider = field('Keep highest results')
  expect(slider).toHaveValue('20')
  expect(slider).toHaveAccessibleDescription("0% keeps only each rider's highest value, 100% keeps all values")
  fireEvent.change(slider, { target: { value: '0' } })
  await tick(/^Threshold configurable/)
  await tick(/^Granularity configurable/)
  await click('Save graph')
  await waitFor(isClosed)
  expect(saved(api)[0].definition).toMatchObject({
    type: 'scatter', threshold_pct: 0, threshold_configurable: true, granularity_configurable: true,
  })
})

test('a range is offered only for the average', async () => {
  await open()
  const range = () => dialog().queryByRole('checkbox', { name: /^Add range/ })
  expect(range()).not.toBeInTheDocument()
  await choose('Metric', 'temperature_c')
  expect(range()).toBeInTheDocument()
  await choose('Summary', 'max')
  expect(range()).not.toBeInTheDocument()
})

test('comparing: up to four periods of one metric', async () => {
  const api = await open()
  typeName('Year by year')
  await choose('Metric', 'distance_km')
  for (let i = 0; i < 4; i++) await click('Add period')
  expect(button('Add period')).toBeDisabled()
  expect(button('Add metric')).toBeDisabled()
  await click('Remove period 4')
  await click('Remove period 3')
  fireEvent.change(field('Go back 2'), { target: { value: '101' } })
  await click('Save graph')
  expect(field('Go back 2')).toBeInvalid()
  expect(saved(api)).toEqual([])
  fireEvent.change(field('Go back 2'), { target: { value: '6' } })
  await choose('Unit 2', 'week')
  await click('Save graph')
  await waitFor(isClosed)
  expect(saved(api)[0].definition).toMatchObject({ compare: [{ amount: 1, unit: 'year' }, { amount: 6, unit: 'week' }] })
})

test('nothing is sent without a name or a metric', async () => {
  const api = await open()
  await click('Save graph')
  await choose('Metric', 'tss')
  typeName('   ')
  await click('Save graph')
  expect(field('Name')).toBeInvalid()
  typeName('Load')
  await click('Add metric')
  await click('Save graph')
  expect(field('Metric 2')).toBeInvalid()
  expect(saved(api)).toEqual([])
})

test('a taken name is said at the name, with everything still filled in', async () => {
  const api = await open(fakeApi({ summary: values, coachGraphs: [CLIMB] }))
  typeName('MY CLIMBS')
  await choose('Metric', 'tss')
  await click('Save graph')
  await waitFor(() => expect(field('Name')).toHaveAccessibleDescription('You already use this name. Choose another one.'))
  await waitFor(() => expect(field('Name')).toHaveFocus())
  expect(field('Metric')).toHaveValue('tss')
  expect(cards()).toEqual(['MY CLIMBS']) // the preview: nothing was switched on
  typeName('Load')
  await click('Save graph')
  await waitFor(isClosed)
  expect(saved(api).map((g) => g.name)).toEqual(['My climbs', 'Load'])
})

test('a save that fails says why, keeps the form, and can be tried again', async () => {
  const api = await open()
  typeName('Load')
  await choose('Metric', 'tss')
  api.fail('/api/graphs', DOWN)
  await click('Save graph')
  expect(await dialog().findByRole('alert')).toHaveTextContent(`The graph was not saved. ${DOWN}`)
  expect([field('Name'), field('Metric')].map((f) => (f as HTMLInputElement).value)).toEqual(['Load', 'tss'])
  await click('Save graph')
  await waitFor(isClosed)
  expect(saved(api)).toHaveLength(1)
})

test('while it saves, the window can not be closed or the graph saved again', async () => {
  const api = await open()
  typeName('Load')
  await choose('Metric', 'tss')
  let answer: (response: Response) => void = () => {}
  api.fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  await click('Save graph')
  expect(button('Close')).toBeDisabled()
  expect(button('Saving...')).toBeDisabled()
  expect(fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))).toBe(false)
  answer(new Response(JSON.stringify({ detail: DOWN }), { status: 503 }))
  expect(await dialog().findByRole('alert')).toHaveTextContent(DOWN)
  expect(button('Close')).toBeEnabled()
})

test.each(['closed', 'saved'])('a new graph starts empty after the last one was %s', async (end) => {
  await open()
  await click('Scatter')
  typeName('Load')
  await choose('Metric', 'tss')
  await click(end === 'saved' ? 'Save graph' : 'Close')
  await waitFor(isClosed)
  await openBuilder()
  expect(field('Name')).toHaveValue('')
  expect(field('Metric')).toHaveValue('')
  expect(button('Line')).toHaveAttribute('aria-pressed', 'true')
})

test('Escape in an open settings box closes only the box', async () => {
  await open()
  await choose('Metric', 'tss')
  await click('Settings')
  const box = dialog().getByRole('switch')
  box.focus()
  expect(fireEvent.keyDown(box, { key: 'Escape' })).toBe(false) // so the browser leaves the window open
  expect(dialog().queryByRole('switch')).not.toBeInTheDocument()
  expect(fireEvent.keyDown(field('Name'), { key: 'Escape' })).toBe(true)
})

test('when the metrics can not be loaded the window says so, and trying again helps', async () => {
  const api = await openPage()
  api.fail('/api/metrics', DOWN)
  await userEvent.click(screen.getByRole('button', { name: '+ New graph' }))
  expect(await dialog().findByRole('alert')).toHaveTextContent(DOWN)
  await click('Try again')
  await dialog().findByLabelText('Name')
  await waitFor(() => expect(field('Name')).toHaveFocus())
})

test('metrics that load on a second opening leave no old error on the new card', async () => {
  const api = await openPage()
  api.fail('/api/metrics', DOWN)
  await userEvent.click(newGraphButton())
  await dialog().findByRole('alert')
  await click('Close')
  await openBuilder()
  typeName('Load')
  await choose('Metric', 'tss')
  await click('Save graph')
  await waitFor(isClosed)
  expect(await screen.findByRole('img', { name: 'Load. Line chart of Ada, Cleo, Dan.' })).toBeInTheDocument()
  expect(screen.queryByText(DOWN)).not.toBeInTheDocument()
})

test('the same period twice is refused at its row', async () => {
  const errors = vi.spyOn(console, 'error')
  const api = await open()
  typeName('Year by year')
  await choose('Metric', 'distance_km')
  await click('Add period')
  await click('Add period')
  expect([field('Go back 1'), field('Go back 2')].map((f) => (f as HTMLInputElement).value)).toEqual(['1', '2'])
  fireEvent.change(field('Go back 2'), { target: { value: '12' } })
  await choose('Unit 2', 'month')
  expect(field('Go back 2')).toHaveAccessibleDescription('The same dates as "Go back 1". Choose another period, or remove this one.')
  await click('Save graph')
  expect(field('Go back 2')).toBeInvalid()
  expect(saved(api)).toEqual([])
  await choose('Unit 2', 'week')
  expect(field('Go back 2')).toBeValid()
  await click('Save graph')
  await waitFor(isClosed)
  expect(saved(api)[0].definition).toMatchObject({ compare: [{ amount: 1, unit: 'year' }, { amount: 12, unit: 'week' }] })
  expect(errors).not.toHaveBeenCalled()
  errors.mockRestore()
})

test('periods stay in sight when another type brings a second metric, and can be removed', async () => {
  await open()
  await choose('Metric', 'distance_km')
  await click('Add period')
  await click('Bar total')
  await click('Add metric')
  await click('Line')
  expect(button('Add metric')).toBeEnabled()
  expect(field('Go back 1')).toBeDisabled()
  expect(dialog().getByText('Not used: only a graph with one metric can compare periods.')).toBeInTheDocument()
  await click('Remove metric 2')
  expect(field('Go back 1')).toBeEnabled()
  expect(button('Add metric')).toBeDisabled()
  expect(dialog().getByText('To add a metric, remove the periods to compare with.')).toBeInTheDocument()
  await click('Remove period 1')
  expect(button('Add metric')).toBeEnabled()
})

test('while it saves, Escape is stopped, a window closed anyway opens again, and a failure gives the focus back', async () => {
  const api = await open()
  typeName('Load')
  await choose('Metric', 'tss')
  let answer: (response: Response) => void = () => {}
  api.fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  await click('Save graph')
  newGraphButton().focus() // a browser takes the focus from a button that goes off, and jsdom doesn't
  expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false)
  expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false)
  ;(screen.getByRole('dialog') as HTMLDialogElement).close()
  expect(screen.getByRole('dialog')).toHaveAttribute('open')
  answer(new Response(JSON.stringify({ detail: DOWN }), { status: 503 }))
  expect(await dialog().findByRole('alert')).toHaveTextContent(DOWN)
  await waitFor(() => expect(button('Save graph')).toHaveFocus())
  expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true)
})
