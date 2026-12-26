import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { formatDay, lastWeeks } from '../../lib/dates'
import { ACCOUNTS, type fakeApi } from '../../test/fakeApi'
import { openApp } from '../../test/openApp'

// Season 2026 of the test data is the current one. Only the date is fixed; timers run as always.
beforeEach(() => void vi.setSystemTime(new Date(2026, 11, 24, 12)))
afterEach(() => void vi.useRealTimers())

async function open() {
  const api = await openApp()
  await screen.findByText('5 riders')
  await userEvent.click(screen.getByRole('button', { name: 'Configure' }))
  return api
}

/** A new page in the same browser. */
function reload() {
  cleanup()
  return open()
}

const panel = () => within(screen.getByRole('region', { name: 'Configuration' }))
const chip = (name: string) => panel().getByRole('button', { name })
const chips = () => panel().getAllByRole('listitem').map((item) => item.textContent)
const charts = () =>
  screen
    .getAllByRole('region')
    .filter((region) => region !== screen.getByRole('region', { name: 'Configuration' }))
    .map((chart) => within(chart).getByRole('heading').textContent)
const field = (name: string) => panel().getByRole('textbox', { name })
const shownDates = () => [field('Start'), field('End')].map((input) => (input as HTMLInputElement).value)
const lastWeeksShown = (weeks: number) => {
  const { start, end } = lastWeeks(weeks)
  return [formatDay(start), formatDay(end)]
}
/** In "Weeks back": the text beside the slider. */
const weeksText = () => panel().getByText(/^Last /, { selector: 'label' }).parentElement!.textContent
const slideTo = (weeks: number) => fireEvent.change(panel().getByRole('slider'), { target: { value: String(weeks) } })
const pickSeason = (season: string) => userEvent.selectOptions(screen.getByRole('combobox', { name: 'Season' }), season)

async function openDateRange() {
  const api = await open()
  await userEvent.click(chip('Date range'))
  return api
}

async function type(name: string, text: string) {
  await userEvent.clear(field(name))
  await userEvent.type(field(name), `${text}{Enter}`)
}

test('first use: the last 12 weeks, three charts, two per row', async () => {
  await open()
  expect(weeksText()).toBe('Last 12 weeks · 01/10/2026 – 24/12/2026')
  const slider = panel().getByRole('slider', { name: 'Last 12 weeks' })
  expect(slider).toHaveValue('12')
  expect(slider).toHaveAccessibleDescription('01/10/2026 – 24/12/2026')
  expect(charts()).toEqual(['Trainings Total', 'Average Ride Temperature', 'Climb Trend'])
  expect(chip('Two charts per row')).toHaveAttribute('aria-pressed', 'true')
})

test('a chip puts its chart at the top, and takes it away', async () => {
  await open()
  await userEvent.click(chip('Distance Trend'))
  expect(charts()).toEqual(['Distance Trend', 'Trainings Total', 'Average Ride Temperature', 'Climb Trend'])
  expect(chip('Distance Trend')).toHaveAttribute('aria-pressed', 'true')
  for (const name of charts()) await userEvent.click(chip(name!))
  expect(charts()).toEqual([])
  expect(screen.getByText('Select a graph')).toBeInTheDocument()
})

test('the type filters the chips, and the charts stay', async () => {
  await open()
  expect(chips()).toHaveLength(21)
  for (const [type, count] of [['Training', 5], ['Performance', 6], ['Metrics', 9], ['Rider Comparison', 1]] as const) {
    await userEvent.selectOptions(panel().getByRole('combobox', { name: 'Current type' }), type)
    expect(chips()).toHaveLength(count)
  }
  expect(charts()).toHaveLength(3)
})

/** The last request for the riders, and the last one for their classes. */
const lastAsked = (api: ReturnType<typeof fakeApi>) =>
  ['/api/riders?', '/api/rider-classes?'].map((start) => api.paths().findLast((path) => path.startsWith(start)))

test('the slider moves the dates, and the riders and their classes are asked for again', async () => {
  const api = await open()
  slideTo(1)
  expect(weeksText()).toBe('Last week · 17/12/2026 – 24/12/2026')
  slideTo(4)
  expect(weeksText()).toBe('Last 4 weeks · 26/11/2026 – 24/12/2026')
  const { start, end } = lastWeeks(4)
  const asked = expect.stringContaining(`season=2026&start_date=${start}&end_date=${end}`)
  await waitFor(() => expect(lastAsked(api)).toEqual([asked, asked]))
})

test('in a past season the weeks count back from its last day', async () => {
  const api = await open()
  await pickSeason('2024')
  expect(weeksText()).toBe('Last 12 weeks of 2024 · 08/10/2024 – 31/12/2024')
  slideTo(4)
  expect(weeksText()).toBe('Last 4 weeks of 2024 · 03/12/2024 – 31/12/2024')
  const asked = expect.stringContaining('season=2024&start_date=2024-12-03&end_date=2024-12-31')
  await waitFor(() => expect(lastAsked(api)).toEqual([asked, asked]))
  // The season and its dates change together: nothing was asked for 2024 with the dates of 2026.
  expect(api.paths().filter((path) => path.includes('season=2024&start_date=2026'))).toEqual([])
  await pickSeason('2026')
  expect(weeksText()).toBe('Last 4 weeks · 26/11/2026 – 24/12/2026')
})

test('a date range moves to the year of the chosen season', async () => {
  const api = await openDateRange()
  await type('Start', '01/03/2026')
  await type('End', '31/05/2026')
  await pickSeason('2024')
  expect(shownDates()).toEqual(['01/03/2024', '31/05/2024'])
  expect(chip('Date range')).toHaveAttribute('aria-pressed', 'true')
  const asked = expect.stringContaining('season=2024&start_date=2024-03-01&end_date=2024-05-31')
  await waitFor(() => expect(lastAsked(api)).toEqual([asked, asked]))
  expect(api.paths().filter((path) => path.includes('season=2024&start_date=2026'))).toEqual([])
  // Days of another year can still be typed: the season changes the dates only when it is chosen.
  await type('Start', '25/12/2023')
  expect(shownDates()).toEqual(['25/12/2023', '31/05/2024'])
})

test('typed dates are day first', async () => {
  const api = await openDateRange()
  await type('Start', '1/3/2024')
  await type('End', '31/05/2024')
  expect(shownDates()).toEqual(['01/03/2024', '31/05/2024'])
  const asked = expect.stringContaining('start_date=2024-03-01&end_date=2024-05-31')
  expect(lastAsked(api)).toEqual([asked, asked])
})

test('only the controls of the chosen mode are shown, and Date range keeps the dates that were shown', async () => {
  await open()
  slideTo(4)
  expect(panel().queryByRole('textbox')).not.toBeInTheDocument()
  expect(document.querySelector('input[type=date]')).not.toBeInTheDocument()
  await userEvent.click(chip('Date range'))
  expect(shownDates()).toEqual(['26/11/2026', '24/12/2026'])
  expect(panel().queryByRole('slider')).not.toBeInTheDocument()
  await userEvent.click(chip('Weeks back'))
  expect(panel().queryByRole('textbox')).not.toBeInTheDocument()
  expect(weeksText()).toBe('Last 12 weeks · 01/10/2026 – 24/12/2026')
})

test('with the keyboard: the mode comes before its controls, and keeps the focus when it changes', async () => {
  await open()
  chip('Weeks back').focus()
  await userEvent.tab()
  expect(chip('Date range')).toHaveFocus()
  await userEvent.tab()
  expect(panel().getByRole('slider')).toHaveFocus()
  await userEvent.tab({ shift: true })
  await userEvent.keyboard('{Enter}')
  expect(chip('Date range')).toHaveFocus()
  await userEvent.tab()
  expect(field('Start')).toHaveFocus()
})

test('an end before the start moves the start', async () => {
  await openDateRange()
  await type('End', '10/02/2024')
  expect(shownDates()).toEqual(['10/02/2024', '10/02/2024'])
})

test.each([
  ['31/02/2024', 'Enter a date as dd/mm/yyyy'],
  ['2024-03-01', 'Enter a date as dd/mm/yyyy'],
  ['31/12/2014', /^Enter a date from 01\/01\/2015 to /],
  ['01/01/2999', /^Enter a date from 01\/01\/2015 to /],
])('%s is refused and nothing is loaded', async (text, message) => {
  const api = await openDateRange()
  const requests = api.paths().length
  await type('Start', text)
  expect(panel().getByRole('alert')).toHaveTextContent(message)
  expect(field('Start')).toBeInvalid()
  expect(api.paths()).toHaveLength(requests)
  // Dates chosen another way replace the text that was refused.
  await userEvent.click(chip('Weeks back'))
  slideTo(2)
  expect(panel().queryByRole('alert')).not.toBeInTheDocument()
  await userEvent.click(chip('Date range'))
  expect(shownDates()).toEqual(lastWeeksShown(2))
  expect(panel().queryByRole('alert')).not.toBeInTheDocument()
})

test('another season replaces a date that was refused', async () => {
  await openDateRange()
  await type('Start', '31/02/2024')
  expect(panel().getByRole('alert')).toBeInTheDocument()
  await pickSeason('2024')
  expect(shownDates()).toEqual(['01/10/2024', '24/12/2024'])
  expect(panel().queryByRole('alert')).not.toBeInTheDocument()
})

test('a day can be picked in the calendar', async () => {
  await openDateRange()
  const showPicker = vi.fn()
  const calendar = document.querySelector<HTMLInputElement>('input[type=date]')!
  calendar.showPicker = showPicker
  await userEvent.click(chip('Open the calendar: Start'))
  expect(showPicker).toHaveBeenCalledOnce()
  fireEvent.change(calendar, { target: { value: '2024-03-01' } })
  expect(field('Start')).toHaveValue('01/03/2024')
})

test('dates, charts and layout survive a reload', async () => {
  await openDateRange()
  await type('Start', '01/03/2024')
  await type('End', '31/05/2024')
  await userEvent.click(chip('Climb Trend'))
  await userEvent.click(chip('Three charts per row'))
  const api = await reload()
  expect(shownDates()).toEqual(['01/03/2024', '31/05/2024'])
  const asked = expect.stringContaining('start_date=2024-03-01&end_date=2024-05-31')
  expect(lastAsked(api)).toEqual([asked, asked])
  expect(charts()).toEqual(['Trainings Total', 'Average Ride Temperature'])
  expect(chip('Three charts per row')).toHaveAttribute('aria-pressed', 'true')
})

test('stored values that make no sense are ignored', async () => {
  localStorage.setItem(`velodrome.dates.${ACCOUNTS.coach.user_id}`, '{"start":"2024-05-01","end":"2024-03-01"}')
  localStorage.setItem(`velodrome.charts.${ACCOUNTS.coach.user_id}`, '["no-such-chart"]')
  localStorage.setItem(`velodrome.columns.${ACCOUNTS.coach.user_id}`, 'not json')
  await open()
  expect(weeksText()).toBe('Last 12 weeks · 01/10/2026 – 24/12/2026')
  expect(charts()).toHaveLength(3)
  expect(chip('Two charts per row')).toHaveAttribute('aria-pressed', 'true')
})
