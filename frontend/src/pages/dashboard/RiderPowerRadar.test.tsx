import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { SummaryRequest, SummaryResult } from '../../api'
import { SHAPE_PATHS } from '../../riders/shapes'
import { result } from '../../test/chartData'
import { ACCOUNTS, fakeApi } from '../../test/fakeApi'

// jsdom can't lay out a drawing, so ECharts is replaced and only what it is told is checked.
const chart = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn(), dispatchAction: vi.fn(), on: vi.fn() }
vi.mock('echarts/core', () => ({ init: () => chart, use: vi.fn() }))

const { openApp } = await import('../../test/openApp')

const NAME = 'Absolute/Relative Peak Power Per Cyclist'
const setDates = (start: string, end: string) =>
  localStorage.setItem(`velodrome.dates.${ACCOUNTS.coach.user_id}`, JSON.stringify({ start, end }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  localStorage.setItem(`velodrome.charts.${ACCOUNTS.coach.user_id}`, JSON.stringify(['peak-power-per-cyclist']))
  setDates('2023-11-05', '2024-02-10')
})

type Answer = (request: SummaryRequest) => SummaryResult | Promise<SummaryResult>
type Value = number | null
/** The same W/kg at every duration, 100 times as many watts. `values` are the periods' W/kg. */
const powers = (periods: string[], values: Value[], { rider_ids, series }: SummaryRequest): SummaryResult => ({
  periods,
  results: rider_ids.flatMap((id) =>
    series.map(({ metric }, i) => result(id, i, values.map((v) => (v === null || metric.endsWith('_wkg') ? v : v * 100)))),
  ),
})

const FOUR = ['2023-11-01', '2023-12-01', '2024-01-01', '2024-02-01']
const YEAR = Array.from({ length: 12 }, (_, i) => `2024-${String(i + 1).padStart(2, '0')}-01`)
const YEAR_NAMES = YEAR.map((day) => `${day.slice(5, 7)}/2024`)
const fourMonths: Answer = (request) =>
  request.granularity === 'year'
    ? powers(['2022-01-01', '2023-01-01', '2024-01-01'], [2, 4, 3], request)
    : powers(FOUR, [3, null, 4.5, 2], request)
/** The months of 2024 have 1.1, 1.2 and so on to 2.2 W/kg. Other period types have two periods. */
const year: Answer = (request) =>
  request.granularity === 'month'
    ? powers(YEAR, YEAR.map((_, i) => 1.1 + i / 10), request)
    : powers(['2024-01-01', '2024-01-08'], [1, 2], request)

async function open(summary: Answer = fourMonths) {
  const api = fakeApi({ summary })
  await openApp({ api })
  await screen.findByText('5 riders')
  return api
}

/** By text: looking for roles in the whole page takes a quarter of a second. */
const card = () => within(screen.getByText(NAME, { selector: 'h2' }).closest('section')!)
const table = () => within(card().getByRole('table'))
const rows = () => table().getAllByRole('rowheader').slice(1).map((cell) => cell.textContent)
const row = (name: string) =>
  within(table().getByRole('row', { name: new RegExp(`^${name}`) })).getAllByRole('cell').map((cell) => cell.textContent)
type Drawn = { name: string; data: [Value, number][]; lineStyle: { type: unknown }; symbol: string }
/** Without the five benchmark areas. */
const lines = () => (chart.setOption.mock.lastCall![0].series as Drawn[]).slice(5)
const areDrawn = (names: string[]) => waitFor(() => expect(lines().map((s) => s.name)).toEqual(names))
const legend = (name = 'Months') =>
  [...card().getByLabelText(name, { selector: 'ul' }).querySelectorAll('button')].map((button) => button.textContent)
const inLegend = (name: string) => within(card().getByLabelText('Months')).getByText(name).closest('button')!
const toggle = (name: string) => fireEvent.click(inLegend(name))
/** A click outside the settings closes them. */
async function choose(label: string, option: string) {
  if (!card().queryByLabelText(label)) await userEvent.click(card().getByText('Settings'))
  await userEvent.selectOptions(card().getByLabelText(label), option)
}
const clickRider = (name: string) =>
  userEvent.click(
    within(screen.getByRole('complementary', { name: 'Cyclists' })).getByRole('button', { name: new RegExp(`^${name}`) }),
  )
const title = (rider: string, per = 'month', unit = 'W/kg') =>
  `${rider} · Best of each ${per}, against the benchmark levels · ${unit}`

test('starts with the first selected rider by month, in W/kg, over the benchmark levels', async () => {
  const api = await open()
  expect(await card().findByRole('img', { name: `${NAME}. Radar chart of Ada by month.` })).toBeInTheDocument()
  expect(card().getByText(title('Ada'))).toBeInTheDocument()
  expect(api.summaries).toHaveLength(1)
  expect(api.summaries[0]).toMatchObject({
    granularity: 'month', rider_ids: [1], start_date: '2023-11-05', end_date: '2024-02-10',
  })
  expect(api.summaries[0].series).toHaveLength(20)
  await areDrawn(['11/2023', '01/2024', '02/2024'])
  expect(chart.setOption.mock.lastCall![0].series.slice(0, 5).map((s: Drawn) => s.name)).toEqual(['90th', '75th', '50th', '25th', '10th'])
})

test('a month without power data is named, and has no line, legend entry or row', async () => {
  await open()
  expect(await card().findByText('No power data: 12/2023')).toBeInTheDocument()
  await areDrawn(['11/2023', '01/2024', '02/2024'])
  expect(legend()).toEqual(['11/2023', '01/2024', '02/2024'])
  expect(rows()).toEqual(['11/2023', '01/2024', '02/2024'])
  expect(lines().flatMap((s) => s.data.map(([v]) => v))).not.toContain(0)
  expect(card().queryByText(/^Showing/)).toBeNull() // so few that all are on
})

test('a duration without data is a gap in the line and a dash in the table', async () => {
  await open((request) => {
    const answer = powers(FOUR, [3, 3, 3, 3], request)
    // The 3 h values of November
    return { ...answer, results: answer.results.map((r) => (r.series >= 18 ? { ...r, values: [null, 3, 3, 3] } : r)) }
  })
  await areDrawn(['11/2023', '12/2023', '01/2024', '02/2024'])
  expect(lines()[0].data.map(([v]) => v)).toEqual([...Array(9).fill(0.6), null, 0.6]) // 3 of 5 W/kg
  expect(row('11/2023').at(-1)).toBe('–No data')
  expect(card().queryByText(/^No power data/)).toBeNull()
})

test('of twelve months the latest six start on, and the text stays true as the user turns others on and off', async () => {
  await open(year)
  await areDrawn(YEAR_NAMES.slice(6))
  expect(legend()).toEqual(YEAR_NAMES)
  expect(rows()).toEqual(YEAR_NAMES) // also those that are off
  expect(card().getByText('Showing the latest 6 of 12 months with power')).toBeInTheDocument()
  const look = () => lines().map(({ name, symbol, lineStyle }) => [name, symbol, lineStyle.type])
  const december = look().at(-1)
  toggle('01/2024')
  await areDrawn(['01/2024', ...YEAR_NAMES.slice(6)])
  expect(look().at(-1)).toEqual(december)
  expect(card().getByText('Showing 7 of 12 months with power')).toBeInTheDocument()
  toggle('01/2024')
  await areDrawn(YEAR_NAMES.slice(6))
  expect(card().getByText('Showing the latest 6 of 12 months with power')).toBeInTheDocument()
})

test('W and W/kg change the lines and the table, keep what is on, and ask for nothing', async () => {
  const api = await open(year)
  await areDrawn(YEAR_NAMES.slice(6))
  toggle('12/2024')
  expect(row('12/2024')[0]).toBe('2.20')
  await choose('Power', 'W')
  expect(row('12/2024')[0]).toBe('220')
  expect(card().getByText(title('Ada', 'month', 'W'))).toBeInTheDocument()
  await areDrawn(YEAR_NAMES.slice(6, 11))
  expect(api.summaries).toHaveLength(1)
})

test('another period type starts with the latest ones on again', async () => {
  await open(year)
  await areDrawn(YEAR_NAMES.slice(6))
  toggle('12/2024')
  await choose('Lines per', 'week')
  await areDrawn(['01/01/2024 · week', '08/01/2024 · week'])
  await choose('Lines per', 'month')
  await areDrawn(YEAR_NAMES.slice(6))
})

test('another rider starts with the latest ones on again', async () => {
  await open(year)
  await areDrawn(YEAR_NAMES.slice(6))
  toggle('12/2024')
  await choose('Select Cyclist', 'Cleo')
  await areDrawn(YEAR_NAMES.slice(6))
})

test('other dates start with the latest ones on again', async () => {
  await open(year)
  await areDrawn(YEAR_NAMES.slice(6))
  toggle('12/2024')
  fireEvent.click(screen.getByText('Configure'))
  fireEvent.click(screen.getByText('Weeks back'))
  await areDrawn(YEAR_NAMES.slice(6))
})

test('the percentile and the order of the table stay for another period type and rider', async () => {
  await open()
  await card().findByRole('table')
  await userEvent.click(card().getByText('90th', { selector: 'button *, button' }))
  await userEvent.click(table().getByText('5 s'))
  await choose('Lines per', 'year')
  await choose('Select Cyclist', 'Cleo')
  expect(rows()).toEqual(['2023', '2024', '2022'])
  expect(card().getByText('above the 90th percentile', { exact: false })).toBeInTheDocument()
})

test('a period that is turned on gets a free mark, the same in the legend, the table and the chart', async () => {
  const months = Array.from({ length: 40 }, (_, i) => `${2021 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`)
  await open((request) => powers(months, months.map(() => 3), request))
  await waitFor(() => expect(lines()).toHaveLength(6))
  const markOf = (element: Element) => {
    const path = element.querySelector('svg path')!
    return `${path.getAttribute('fill')} ${path.getAttribute('d')}`
  }
  const marks = () =>
    [...card().getByLabelText('Months').querySelectorAll('button[aria-pressed="true"]')].map(markOf)
  const before = marks()
  expect(before).toContain(markOf(inLegend('08/2021'))) // 32 months before 04/2024
  toggle('08/2021')
  await waitFor(() => expect(lines()).toHaveLength(7))
  const [added, ...others] = marks()
  expect(others).toEqual(before)
  expect(before).not.toContain(added)
  const cell = table().getByText('08/2021').closest('th')!
  expect(markOf(cell)).toBe(added)
  const shape = SHAPE_PATHS.findIndex((path) => added.endsWith(path))
  expect(lines()[0]).toMatchObject({ name: '08/2021', symbol: ['emptyCircle', 'emptyRect', 'emptyTriangle', 'emptyDiamond'][shape] })
})

test.each([
  ['day', 'Days', 'Day', ['2023-12-31', '2024-01-01', '2024-01-02'], ['31/12/2023', '02/01/2024'], 'No power data on 1 of 3 days'],
  ['week', 'Weeks', 'Week starting', ['2023-12-25', '2024-01-01', '2024-01-08'], ['25/12/2023 · week', '08/01/2024 · week'], 'No power data in 1 of 3 weeks'],
  ['year', 'Years', 'Year', ['2022-01-01', '2023-01-01', '2024-01-01'], ['2022', '2024'], 'No power data: 2023'],
])('lines per %s', async (granularity, legendName, column, periods, names, missing) => {
  const api = await open((request) =>
    request.granularity === 'month' ? fourMonths(request) : powers(periods, [2, null, 3], request),
  )
  await areDrawn(['11/2023', '01/2024', '02/2024'])
  await choose('Lines per', granularity)
  await areDrawn(names)
  expect(api.summaries.map((s) => s.granularity)).toEqual(['month', granularity])
  expect(card().getByText(title('Ada', granularity))).toBeInTheDocument()
  expect(card().getByText(missing)).toBeInTheDocument()
  expect(legend(legendName)).toEqual(names)
  expect(rows()).toEqual(names)
  expect(table().getByRole('button', { name: column })).toBeInTheDocument()
})

test('while another period type or rider loads, the old values are not shown', async () => {
  const waiting: (() => void)[] = []
  await open(async (request) => {
    if (request.granularity === 'week' || request.rider_ids[0] === 3) {
      await new Promise<void>((resolve) => waiting.push(resolve))
      return powers(['2024-01-01'], [request.rider_ids[0]], request)
    }
    return fourMonths(request)
  })
  await areDrawn(['11/2023', '01/2024', '02/2024'])
  await choose('Lines per', 'week')
  expect(card().getByRole('status')).toHaveTextContent('Loading data...')
  expect(card().queryByRole('table')).toBeNull()
  await waitFor(() => expect(waiting).toHaveLength(1))
  await act(async () => waiting[0]())
  await areDrawn(['01/01/2024 · week'])
  await choose('Select Cyclist', 'Cleo')
  expect(card().getByRole('status')).toHaveTextContent('Loading data...')
  await waitFor(() => expect(waiting).toHaveLength(2))
  await act(async () => waiting[1]())
  expect((await card().findAllByRole('row')).at(-1)).toHaveTextContent('3.00')
})

test('when the shown rider is deselected the chart moves to the first one left, and stays there', async () => {
  const api = await open()
  await areDrawn(['11/2023', '01/2024', '02/2024'])
  await choose('Select Cyclist', 'Dan')
  expect(card().getByText(title('Dan'))).toBeInTheDocument()
  await clickRider('Cleo') // another one
  expect(card().getByText(title('Dan'))).toBeInTheDocument()
  await clickRider('Dan')
  expect(await card().findByText(title('Ada'))).toBeInTheDocument()
  expect(await card().findByRole('table')).toBeInTheDocument()
  await clickRider('Dan')
  expect(card().getByText(title('Ada'))).toBeInTheDocument()
  expect(api.summaries.map((s) => s.rider_ids)).toEqual([[1], [4], [1]])
})

test('the table starts by date, sorts by a duration, and goes back to date order across New Year', async () => {
  await open()
  await card().findByRole('table')
  expect(row('01/2024')[0]).toBe('▲ 4.50 above') // the 75th percentile is 4
  await userEvent.click(table().getByRole('button', { name: '5 s' }))
  expect(rows()).toEqual(['01/2024', '11/2023', '02/2024'])
  await userEvent.click(table().getByRole('button', { name: 'Month' }))
  expect(rows()).toEqual(['11/2023', '01/2024', '02/2024'])
  await userEvent.click(table().getByRole('button', { name: 'Month' }))
  expect(rows()).toEqual(['02/2024', '01/2024', '11/2023'])
})

test('a rider without any power data has no chart, and the card says who', async () => {
  await open((request) => powers(FOUR, [null, null, null, null], request))
  expect(await card().findByText('Ada has no power data in W/kg for these dates')).toBeInTheDocument()
  expect(card().queryByRole('img')).toBeNull()
  expect(card().queryByRole('table')).toBeNull()
})

test('a rider with watts but without any weight: the card says that W has values', async () => {
  await open((request) => {
    const answer = powers(FOUR, [3, 3, null, 3], request)
    const results = answer.results.filter((r) => r.series % 2 === 0)
    return { ...answer, results: [...results, ...results.map((r) => result(1, r.series + 1, [null, null, null, null]))] }
  })
  expect(
    await card().findByText('Ada has power data for these dates, but no weight for W/kg. Choose Absolute (W) in the settings.'),
  ).toBeInTheDocument()
  await choose('Power', 'W')
  expect(rows()).toEqual(['11/2023', '12/2023', '02/2024'])
})

test('months from before the first weight are missing only in W/kg, and are not called months without power', async () => {
  await open((request) => {
    const answer = powers(FOUR, [3, 3, null, 3], request)
    const isPerKg = (series: number) => request.series[series].metric.endsWith('_wkg')
    return { ...answer, results: answer.results.map((r) => (isPerKg(r.series) ? { ...r, values: [null, ...r.values.slice(1)] } : r)) }
  })
  expect(await card().findByText('No weight for W/kg: 11/2023')).toBeInTheDocument()
  expect(card().getByText('No power data: 01/2024')).toBeInTheDocument()
  expect(rows()).toEqual(['12/2023', '02/2024'])
  await choose('Power', 'W')
  expect(rows()).toEqual(['11/2023', '12/2023', '02/2024'])
  expect(card().queryByText(/No weight/)).toBeNull()
})

test('a failed request shows the error, and Try again loads it', async () => {
  let isDown = true
  await open((request) => {
    if (isDown) throw new Error('The database is not available.')
    return fourMonths(request)
  })
  expect(await card().findByText('The database is not available.')).toBeInTheDocument()
  isDown = false
  await userEvent.click(card().getByRole('button', { name: 'Try again' }))
  expect(await card().findByRole('table')).toBeInTheDocument()
})

test('the data table and the files have the months that are on, and the notes of the card', async () => {
  const saved: { name: string; blob?: Blob } = { name: '' }
  URL.createObjectURL = (blob) => {
    saved.blob = blob as Blob
    return 'blob:test'
  }
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.name = this.download
  })
  await open((request) => powers(YEAR, YEAR.map((_, i) => (i === 1 ? null : 1 + i / 10)), request))
  await areDrawn(YEAR_NAMES.slice(6))
  const notes = ['Showing the latest 6 of 11 months with power', 'No power data: 02/2024']
  const openMenu = () => userEvent.click(card().getByRole('button', { name: 'Table, print and download' }))
  await openMenu()
  await userEvent.click(screen.getByText('Download CSV'))
  await waitFor(() => expect(saved.name).toBe('Absolute-Relative Peak Power Per Cyclist - Ada by month 2023-11-05 to 2024-02-10.csv'))
  expect(await saved.blob!.text()).toContain(`\r\n${notes.join('\r\n')}\r\n\r\nMonth,`)

  await openMenu()
  await userEvent.click(screen.getByText('View data table'))
  const dialog = within(document.querySelector('dialog')!)
  for (const note of notes) expect(dialog.getByText(note)).toBeInTheDocument()
  expect(dialog.getByText('Month')).toBeInTheDocument()
  expect([...document.querySelectorAll('dialog tbody th')].map((cell) => cell.textContent)).toEqual([
    ...YEAR_NAMES.slice(6), ...['10th', '25th', '50th', '75th', '90th'].map((p) => `${p} percentile (benchmark)`),
  ])
  expect(dialog.getByText(title('Ada'))).toBeInTheDocument()
  vi.restoreAllMocks()
})
