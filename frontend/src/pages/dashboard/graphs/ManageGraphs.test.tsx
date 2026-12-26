import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Graph, View } from '../../../api'
import { ACCOUNTS, fakeApi, METRICS, tokenOf, values } from '../../../test/fakeApi'
import { CHARTS, viewCharts } from '../charts'
import { chartDetails, graphDetails } from './details'

// jsdom can't lay out a drawing, so ECharts is replaced and only what it is told is checked.
const chart = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn(), dispatchAction: vi.fn(), on: vi.fn() }
vi.mock('echarts/core', () => ({ init: () => chart, use: vi.fn() }))

const { openApp } = await import('../../../test/openApp')

const DOWN = 'The database is not available.'
const GONE = "This item doesn't exist any more."
const COACH = ACCOUNTS.coach.user_id
const TIME = { granularity: 'day', period_summary: 'sum', granularity_configurable: false } as const
const graph = (graph_id: number, name: string, definition: Graph['definition']): Graph => ({ graph_id, name, definition })
const LINE = graph(1, 'Lines', {
  type: 'line', series: [{ metric: 'distance_km', day_summary: 'sum', band: false }], ...TIME, compare: [],
})
const TOTAL = graph(2, 'Totals', { type: 'bar_total', series: [{ metric: 'power_5s_w', summary: 'top3' }] })
const BARS = graph(3, 'Bars', { type: 'bar_time', series: { metric: 'tss', day_summary: 'sum' }, ...TIME })
const DOTS = graph(4, 'Dots', {
  type: 'scatter', series: { metric: 'tss', day_summary: 'sum' }, ...TIME, threshold_pct: 35, threshold_configurable: true,
})

type Api = ReturnType<typeof fakeApi>
const setShown = (ids: string[]) => localStorage.setItem(`velodrome.charts.${COACH}`, JSON.stringify(ids))
const setUnticked = (ids: string[]) => localStorage.setItem(`velodrome.unticked.${COACH}`, JSON.stringify(ids))
const withGraphs = (...coachGraphs: Graph[]) => fakeApi({ coachGraphs, summary: values })

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.setItem(`velodrome.dates.${COACH}`, JSON.stringify({ start: '2024-03-01', end: '2024-03-31' }))
  setShown([])
})

/** The Dashboard with the panel open. Ada (1), Cleo (3) and Dan (4) are selected. */
async function openPage(api: Api) {
  cleanup()
  await openApp({ api })
  await screen.findByText('5 riders')
  fireEvent.click(screen.getByText('Configure'))
  return api
}

async function open(api: Api = withGraphs(LINE, TOTAL, BARS, DOTS)) {
  await openPage(api)
  await userEvent.click(screen.getByRole('button', { name: 'Manage graphs' }))
  return api
}

const drawer = () => within(screen.getByRole('dialog', { name: 'Manage graphs' }))
const press = (name: string) => userEvent.click(drawer().getByRole('button', { name }))
const list = (name: string) => within(drawer().getByRole('list', { name }))
const names = (name: string) => list(name).getAllByRole('checkbox').map((box) => box.closest('label')!.textContent)
const box = (name: string) => drawer().getByRole('checkbox', { name })
const editor = () => within(screen.getByRole('dialog', { name: 'Edit graph' }))
const field = (name: string) => editor().getByLabelText(name)
const typeName = (name: string) => fireEvent.change(field('Name'), { target: { value: name } })
const save = () => userEvent.click(editor().getByRole('button', { name: 'Save graph' }))
const isSaved = () => waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit graph' })).not.toBeInTheDocument())
const question = () => within(screen.getByRole('dialog', { name: 'Delete this graph?' }))
const answer = (name: 'Delete' | 'Cancel') => userEvent.click(question().getByRole('button', { name }))
const cards = () => [...document.querySelectorAll('main section[data-kind] h2')].map((title) => title.textContent)
const chip = (name: string) =>
  within(screen.getByRole('region', { name: 'Configuration' })).getByRole('button', { name })
const hasChip = (name: string) =>
  within(screen.getByRole('region', { name: 'Configuration' })).queryByRole('button', { name }) !== null
const ownChips = () =>
  within(within(screen.getByRole('region', { name: 'Configuration' })).getByRole('list', { name: 'My Graphs' }))
    .getAllByRole('button')
    .map((button) => button.textContent)
const auth = { Authorization: `Bearer ${tokenOf(ACCOUNTS.coach)}` }

async function edit(name: string) {
  await press(`Edit: ${name}`)
  await editor().findByLabelText('Name')
}

// --- The lists

test('it lists both kinds, all ticked at first, and a questionnaire graph can be left out of the menu', async () => {
  await open()
  expect(names('My Graphs')).toEqual(['Lines', 'Totals', 'Bars', 'Dots'])
  expect(names('Basic Graphs')).toHaveLength(21)
  expect(names('Basic Graphs').filter((name) => name!.endsWith(' · Not available yet'))).toHaveLength(9)
  const sleep = box('Sleep hours · Not available yet')
  expect(drawer().queryAllByRole('checkbox', { checked: false })).toEqual([])
  expect(chip('Sleep hours · Not available yet')).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(sleep)
  expect(sleep).not.toBeChecked()
  expect(hasChip('Sleep hours · Not available yet')).toBe(false)
  expect(cards()).toEqual([])
  await press('Close')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('unticking takes a graph out of the menu and off the page, and ticking brings back only its chip', async () => {
  setShown(['climb-trend', 'graph-2', 'graph-1'])
  const api = await open()
  fireEvent.click(box('Totals'))
  fireEvent.click(box('Climb Trend')) // right after it
  expect([hasChip('Totals'), hasChip('Climb Trend')]).toEqual([false, false])
  expect(cards()).toEqual(['Lines'])
  await open(api)
  expect([box('Totals'), box('Climb Trend'), box('Lines')].map((b) => (b as HTMLInputElement).checked)).toEqual([false, false, true])
  fireEvent.click(box('Totals'))
  expect(chip('Totals')).toHaveAttribute('aria-pressed', 'false')
  expect(cards()).toEqual(['Lines'])
  expect(ownChips()).toEqual(['Lines', 'Totals', 'Bars', 'Dots'])
})

test('what is on the page is in the menu, also when the browser kept it as unticked', async () => {
  setShown(['climb-trend'])
  setUnticked(['climb-trend'])
  await openPage(withGraphs())
  expect(chip('Climb Trend')).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(chip('Climb Trend'))
  expect(chip('Climb Trend')).toHaveAttribute('aria-pressed', 'false')
})

test('another user has their own menu', async () => {
  setUnticked(['climb-trend'])
  await openApp({ as: 'admin' })
  fireEvent.click(screen.getByText('Configure'))
  expect(hasChip('Climb Trend')).toBe(true)
})

test('a new graph is in the menu and on the page, whatever is unticked', async () => {
  setUnticked(['graph-1', 'climb-trend'])
  await open(withGraphs(LINE, TOTAL))
  await press('New graph')
  const builder = within(screen.getByRole('dialog', { name: 'New graph' }))
  fireEvent.change(await builder.findByLabelText('Name'), { target: { value: 'Load' } })
  fireEvent.change(builder.getByLabelText('Metric'), { target: { value: 'tss' } })
  await userEvent.click(builder.getByRole('button', { name: 'Save graph' }))
  await waitFor(() => expect(cards()).toEqual(['Load']))
  expect(ownChips()).toEqual(['Totals', 'Load'])
})

test('a graph made after a view was saved stays in the menu when that view is opened', async () => {
  const older: View = { view_id: 1, name: 'Older', ...viewCharts(['graph-2'], ['graph-1'], [LINE, TOTAL]) }
  const load = { ...DOTS, name: 'Load' }
  const api = await openPage(fakeApi({ coachGraphs: [LINE, TOTAL, load], coachViews: [older], summary: values }))
  fireEvent.click(tab('Older'))
  expect(cards()).toEqual(['Totals'])
  const isStillThere = () => {
    expect(ownChips()).toEqual(['Totals', 'Load'])
    expect(updateButton()).not.toBeInTheDocument()
  }
  isStillThere()
  fireEvent.click(tab('Manage graphs'))
  expect(box('Load')).toBeChecked()
  await openPage(api)
  expect(tab('Older')).toHaveAttribute('aria-pressed', 'true')
  isStillThere()
  fireEvent.click(tab('Older'))
  expect(tab('Older')).toHaveAttribute('aria-pressed', 'false')
  isStillThere()
})

test('a list with nothing ticked says where to tick', async () => {
  setUnticked([...CHARTS.map(({ id }) => id).filter((id) => id !== 'best-powers'), 'graph-1'])
  await openPage(withGraphs(LINE))
  expect(await screen.findByText(/^None of your graphs are ticked\. .*"Manage graphs"/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Current type'), { target: { value: 'Training' } })
  expect(screen.getByText(/^No graphs of the type Training are ticked\. .*"Manage graphs"/)).toBeInTheDocument()
  expect(screen.getByText(/^Open Configure and pick charts/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Manage graphs' }))
  fireEvent.click(box('Best Powers'))
  expect(screen.getByText(/^No basic graphs are ticked\. .*"Manage graphs"/)).toBeInTheDocument()
  expect(screen.getByText('No graphs are ticked. Open Configure and tick some in Manage graphs')).toBeInTheDocument()
})

test('without own graphs it says so, and a new one can be made', async () => {
  const api = await open(withGraphs())
  expect(drawer().getByText(/^You have no graphs of your own yet/)).toBeInTheDocument()
  await press('New graph')
  const builder = within(screen.getByRole('dialog', { name: 'New graph' }))
  fireEvent.change(await builder.findByLabelText('Name'), { target: { value: 'Load' } })
  await userEvent.selectOptions(builder.getByLabelText('Metric'), 'tss')
  await userEvent.click(builder.getByRole('button', { name: 'Save graph' }))
  await waitFor(() => expect(box('Load')).toBeChecked())
  expect(api.storedGraphs()).toHaveLength(1)
})

test('when the own graphs can not be loaded the others still work, and trying again helps', async () => {
  const api = withGraphs(LINE)
  api.fail('/api/graphs', DOWN)
  await open(api)
  expect(drawer().getByRole('alert')).toHaveTextContent(DOWN)
  await userEvent.click(box('Climb Trend'))
  expect(hasChip('Climb Trend')).toBe(false)
  await press('Try again')
  await waitFor(() => expect(names('My Graphs')).toEqual(['Lines']))
})

// --- Details

test('details open per graph', async () => {
  await open()
  const more = drawer().getByRole('button', { name: 'Details: Dots' })
  expect(more).toHaveAttribute('aria-expanded', 'false')
  await userEvent.click(more)
  expect(more).toHaveAttribute('aria-expanded', 'true')
  await drawer().findByText('TSS: Sum')
  expect(drawer().getByText('35%')).toBeInTheDocument()
  await press('Details: Sleep hours')
  expect(drawer().getByText(/^From the riders' questionnaire/)).toBeInTheDocument()
})

const text = (details: ReturnType<typeof chartDetails>) => details?.map(({ label, values }) => `${label}: ${values.join(', ')}`)

test('the details of an own graph name everything that was chosen', () => {
  expect(text(graphDetails({
    type: 'line', series: [{ metric: 'temperature_c', day_summary: 'mean', band: true }],
    granularity: 'week', period_summary: 'max', granularity_configurable: true,
    compare: [{ amount: 1, unit: 'year' }, { amount: 6, unit: 'week' }],
  }, METRICS))).toEqual([
    'Type: Line', 'Metrics: Temperature [°C]: Average', 'Granularity: Week', 'Days combined by: Maximum',
    'Lowest to highest ride: Temperature [°C]', 'Compared with: 1 year earlier, 6 weeks earlier',
    'Configurable: Cyclist, Granularity',
  ])
  expect(text(graphDetails(DOTS.definition, METRICS))).toEqual([
    'Type: Scatter', 'Metrics: TSS: Sum', 'Granularity: Day', 'Keep highest results: 35%', 'Configurable: Threshold',
  ])
  expect(text(graphDetails(TOTAL.definition, METRICS))).toEqual(['Type: Bar total', 'Metrics: Best power 5 s [W]: Top 3'])
})

type LineGraph = Extract<Graph['definition'], { type: 'line' }>
const lineDetail = (label: string, over: Partial<LineGraph>) =>
  graphDetails({ ...(LINE.definition as LineGraph), granularity: 'week', ...over }, METRICS).find((d) => d.label === label)?.values

test('the details say how the days of each metric are combined, as the chart does it', () => {
  const combined = (over: Partial<LineGraph>) => lineDetail('Days combined by', over)
  const series: LineGraph['series'] = [
    { metric: 'tss', day_summary: 'sum', band: false },
    { metric: 'intensity_factor', day_summary: 'mean', band: false },
  ]
  const each = ['TSS: Sum', 'Intensity factor (IF): Average']
  expect(combined({ series })).toEqual(each)
  expect(combined({ series, granularity: 'day', granularity_configurable: true })).toEqual(each)
  expect(combined({ series, granularity: 'day' })).toBeUndefined()
  expect(combined({ series, period_summary: 'max' })).toEqual(['Maximum'])
  expect(combined({ series, period_summary: 'max', granularity: 'day', granularity_configurable: true })).toEqual(['Maximum'])
})

test('the details list a range only when the chart draws it', () => {
  const range = (over: Partial<LineGraph>) =>
    lineDetail('Lowest to highest ride', { series: [{ metric: 'tss', day_summary: 'mean', band: true }], ...over })
  expect(range({ period_summary: 'sum' })).toBeUndefined()
  expect(range({ period_summary: 'mean' })).toEqual(['TSS'])
  expect(range({ period_summary: 'sum', granularity: 'day' })).toEqual(['TSS']) // single days aren't combined
})

test('the details of a ready-made chart come from what it is drawn from', () => {
  expect(text(chartDetails('tss-weekly-average', METRICS))).toEqual([
    'Shows: Average of the days with a ride, per week · TSS', 'Type: Line', 'Metrics: TSS: Average',
    'Granularity: Week', 'Days combined by: Average',
  ])
  expect(text(chartDetails('power-5s', METRICS))).toEqual([
    'Shows: Best of each day', 'Type: Line',
    'Metrics: Best power 5 s [W or W/kg]: Maximum, Weight used for W/kg [kg]: Average',
    'Granularity: Day', 'Configurable: W/kg or W',
  ])
  expect(text(chartDetails('peak-power-per-cyclist', METRICS))).toEqual(expect.arrayContaining([
    'Type: Radar', 'Granularity: Month', 'Configurable: Cyclist, Granularity, W/kg or W',
  ]))
  // All but the nine of the questionnaire.
  expect(CHARTS.filter(({ id }) => chartDetails(id, METRICS))).toHaveLength(12)
})

// --- Editing

test.each([
  ['Totals', 'Bar total', TOTAL],
  ['Bars', 'Bar time', BARS],
  ['Dots', 'Scatter', DOTS],
  ['Lines', 'Line', LINE],
])('%s opens on its own type and keeps it, also after a reload', async (name, type, saved) => {
  const api = await open()
  await edit(name)
  expect(within(editor().getByRole('group', { name: 'Type of graph' })).getByRole('button', { pressed: true })).toHaveTextContent(type)
  expect(field('Name')).toHaveValue(name)
  typeName(`${name} 2`)
  await save()
  await isSaved()
  expect(api.storedGraphs().find((g) => g.graph_id === saved.graph_id)).toEqual({ ...saved, name: `${name} 2` })
  await open(api)
  await edit(`${name} 2`)
  expect(within(editor().getByRole('group', { name: 'Type of graph' })).getByRole('button', { pressed: true })).toHaveTextContent(type)
})

test('an edited graph keeps its place and is drawn with values of its new metric', async () => {
  setShown(['climb-trend', 'graph-1'])
  const api = await open()
  await screen.findByRole('img', { name: 'Lines. Line chart of Ada, Cleo, Dan.' })
  await edit('Lines')
  await userEvent.selectOptions(field('Metric'), 'elevation_gain_m')
  await save() // under its own name
  await isSaved()
  expect(cards()).toEqual(['Climb Trend', 'Lines'])
  // Same dates, riders and granularity: only the metric says that the old answer is of no use.
  await waitFor(() =>
    expect(api.summaries.at(-1)).toMatchObject({ rider_ids: [1, 3, 4], series: [{ metric: 'elevation_gain_m', day_summary: 'sum' }] }),
  )
})

test('editing a hidden graph leaves it hidden, and closing without saving changes nothing', async () => {
  const api = await open()
  await edit('Dots')
  typeName('Other')
  await userEvent.click(editor().getByRole('button', { name: 'Close' }))
  expect(api.storedGraphs()).toEqual([LINE, TOTAL, BARS, DOTS])
  await edit('Dots')
  expect(field('Name')).toHaveValue('Dots')
  typeName('Hard days')
  await save()
  await isSaved()
  expect(names('My Graphs')).toEqual(['Lines', 'Totals', 'Bars', 'Hard days'])
  expect(chip('Hard days')).toHaveAttribute('aria-pressed', 'false')
  expect(cards()).toEqual([])
})

test('a new graph starts empty after an edit', async () => {
  await open()
  await edit('Dots')
  await userEvent.click(editor().getByRole('button', { name: 'Close' }))
  await press('New graph')
  const builder = within(screen.getByRole('dialog', { name: 'New graph' }))
  expect(await builder.findByLabelText('Name')).toHaveValue('')
  expect(builder.getByLabelText('Metric')).toHaveValue('')
  expect(builder.getByRole('button', { name: 'Line' })).toHaveAttribute('aria-pressed', 'true')
})

test('a taken name and a failed save keep what was typed', async () => {
  const api = await open()
  await edit('Dots')
  typeName('BARS')
  await save()
  await waitFor(() => expect(field('Name')).toHaveAccessibleDescription('You already use this name. Choose another one.'))
  typeName('Hard days')
  api.fail('/api/graphs/4', DOWN)
  await save()
  expect(await editor().findByText(`The graph was not saved. ${DOWN}`)).toBeInTheDocument()
  expect(field('Name')).toHaveValue('Hard days')
  expect(field('Keep highest results')).toHaveValue('35')
  await save()
  await isSaved()
  expect(api.storedGraphs()[3]).toEqual({ ...DOTS, name: 'Hard days' })
})

test('a graph that was deleted elsewhere leaves the list, and the window keeps what was typed', async () => {
  const api = await open()
  await edit('Dots')
  await api.fetch('/api/graphs/4', { method: 'DELETE', headers: auth })
  typeName('Hard days')
  await save()
  expect(await editor().findByText(`The graph was not saved. ${GONE}`)).toBeInTheDocument()
  expect(names('My Graphs')).toEqual(['Lines', 'Totals', 'Bars'])
  expect(field('Name')).toHaveValue('Hard days')
  expect(field('Metric')).toHaveValue('tss')
  await userEvent.click(editor().getByRole('button', { name: 'Close' }))
  expect(drawer().getByRole('heading', { name: 'Manage graphs' })).toHaveFocus()
})

test('the window says what it can not keep of a graph', async () => {
  await open(withGraphs(graph(1, 'Sleep', {
    type: 'line', ...TIME, compare: [],
    series: [{ metric: 'sleep_hours', day_summary: 'mean', band: false }, { metric: 'tss', day_summary: 'sum', band: false }],
  })))
  await edit('Sleep')
  expect(editor().getByRole('note')).toHaveTextContent('Sleep hours will be left out when you save')
  expect(field('Metric')).toHaveValue('tss')
})

// --- Deleting

const BOTH: View = { view_id: 1, name: 'Both', ...viewCharts(['graph-4', 'climb-trend'], [], [LINE, DOTS]) }
const ONLY: View = { view_id: 2, name: 'Only dots', ...viewCharts(['graph-4'], [], [LINE, DOTS]) }
const withViews = () => fakeApi({ coachGraphs: [LINE, DOTS], coachViews: [BOTH, ONLY], summary: values })
const setOpenView = ({ view_id }: View) => localStorage.setItem(`velodrome.view.${COACH}`, String(view_id))
const tab = (name: string) => screen.getByRole('button', { name })
const updateButton = () => screen.queryByRole('button', { name: 'Update view' })

test('deleting asks first, and names the views that use the graph', async () => {
  const api = await open(withViews())
  await press('Delete: Lines')
  expect(question().getByText(/No saved view shows it\.$/)).toBeInTheDocument()
  await answer('Cancel')
  await press('Delete: Dots')
  expect(question().getByText(/"Dots" will be deleted\..* "Both" and "Only dots" show it\./)).toBeInTheDocument()
  await answer('Cancel')
  expect(api.storedGraphs()).toEqual([LINE, DOTS])
})

test('without the saved views the question does not say which ones show the graph', async () => {
  const api = withViews()
  api.fail('/api/views', DOWN)
  await open(api)
  fireEvent.click(drawer().getByRole('button', { name: 'Delete: Dots' }))
  expect(question().getByText(/Saved views that show it stay, without this graph\.$/)).toBeInTheDocument()
})

test('the views of a deleted graph still open, also one that held nothing else', async () => {
  setShown(['graph-4'])
  setOpenView(ONLY)
  const api = await open(withViews())
  await press('Delete: Dots')
  await answer('Delete')
  await waitFor(() => expect(names('My Graphs')).toEqual(['Lines']))
  expect(api.storedGraphs()).toEqual([LINE])
  expect(api.storedViews()).toEqual([BOTH, ONLY]) // not rewritten
  expect(drawer().getByRole('heading', { name: 'Manage graphs' })).toHaveFocus()
  await press('Close')
  expect(tab('Only dots')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('Select a graph')).toBeInTheDocument()
  expect(updateButton()).not.toBeInTheDocument()
  await openPage(api)
  await userEvent.click(tab('Both'))
  expect(cards()).toEqual(['Climb Trend'])
  expect(updateButton()).not.toBeInTheDocument()
})

test('a view keeps its own menu: opened, changed, updated and renamed', async () => {
  const small: View = { view_id: 1, name: 'Small', ...viewCharts(['graph-4'], ['climb-trend', 'graph-1'], [LINE, DOTS]) }
  const api = await openPage(fakeApi({ coachGraphs: [LINE, DOTS], coachViews: [small], summary: values }))
  expect(hasChip('Climb Trend')).toBe(true)
  fireEvent.click(tab('Small'))
  expect([hasChip('Climb Trend'), ownChips()]).toEqual([false, ['Dots']])
  expect(updateButton()).not.toBeInTheDocument()
  fireEvent.click(tab('Manage graphs'))
  fireEvent.click(box('Lines'))
  expect(cards()).toEqual(['Dots']) // only the menu differs
  await userEvent.click(tab('Options: Small'))
  await userEvent.click(tab('Rename'))
  fireEvent.change(screen.getByLabelText('New name for Small'), { target: { value: 'Tiny' } })
  await userEvent.click(tab('Save'))
  await waitFor(() => expect(api.storedViews()).toEqual([{ ...small, name: 'Tiny' }]))
  await userEvent.click(updateButton()!)
  await waitFor(() => expect(updateButton()).not.toBeInTheDocument())
  expect(api.storedViews()[0].available).toEqual([...small.available.slice(0, -1), { graph_id: 1 }, { graph_id: 4 }])
})

test('a new view is saved with the menu as it is', async () => {
  setUnticked(['climb-trend', 'graph-1'])
  const api = await openPage(withGraphs(LINE, DOTS))
  fireEvent.click(tab('Save current view'))
  fireEvent.change(screen.getByLabelText('Name of the new view'), { target: { value: 'Small' } })
  await userEvent.click(tab('Save'))
  await waitFor(() => expect(api.storedViews()).toHaveLength(1))
  const { available } = api.storedViews()[0]
  expect(available).toHaveLength(21 - 1 + 1)
  expect(available).not.toContainEqual({ basic: 'climb-trend' })
  expect(available.at(-1)).toEqual({ graph_id: 4 })
})

test('a view with a deleted graph can still be renamed', async () => {
  const api = await openPage(fakeApi({ coachViews: [BOTH] }))
  await userEvent.click(tab('Options: Both'))
  await userEvent.click(tab('Rename'))
  await userEvent.type(screen.getByRole('textbox', { name: 'New name for Both' }), ' 2{Enter}')
  await screen.findByRole('button', { name: 'Both 2' })
  expect(api.storedViews()).toEqual([{ ...BOTH, name: 'Both 2' }])
})

test('a delete that fails keeps the graph and says why', async () => {
  setShown(['graph-4'])
  const api = await open()
  api.fail('/api/graphs/4', DOWN)
  await press('Delete: Dots')
  await answer('Delete')
  expect(await drawer().findByRole('alert')).toHaveTextContent(`"Dots" was not deleted. ${DOWN}`)
  expect(cards()).toEqual(['Dots'])
})

test('deleting a graph that is already gone takes it off the list, without an error', async () => {
  setShown(['graph-4'])
  const api = await open()
  await api.fetch('/api/graphs/4', { method: 'DELETE', headers: auth })
  await press('Delete: Dots')
  await answer('Delete')
  await waitFor(() => expect(names('My Graphs')).toEqual(['Lines', 'Totals', 'Bars']))
  expect(drawer().getByRole('button', { name: 'Close' })).toBeEnabled()
  expect(drawer().queryByRole('alert')).not.toBeInTheDocument()
  expect(cards()).toEqual([])
})

test('while it deletes, the drawer stays open', async () => {
  const api = await open()
  let respond: (response: Response) => void = () => {}
  api.fetch.mockImplementationOnce(() => new Promise((resolve) => (respond = resolve)))
  await press('Delete: Dots')
  await answer('Delete')
  expect(drawer().getByRole('button', { name: 'Close' })).toBeDisabled()
  expect(drawer().getByRole('button', { name: 'Delete: Lines' })).toBeDisabled()
  expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false)
  respond(new Response(null, { status: 204 }))
  await waitFor(() => expect(names('My Graphs')).toEqual(['Lines', 'Totals', 'Bars']))
  expect(drawer().getByRole('button', { name: 'Close' })).toBeEnabled()
})
