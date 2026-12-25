import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeApi } from '../test/fakeApi'
import { openApp } from '../test/openApp'

// Season 2026 of the test data is the current one. Only the date is fixed; timers run as always.
beforeEach(() => void vi.setSystemTime(new Date(2026, 11, 24, 12)))
afterEach(() => void vi.useRealTimers())

const panel = () => within(screen.getByRole('complementary', { name: 'Cyclists' }))
const filter = () => within(panel().getByRole('group', { name: 'Filter by power' }))
/** Without the class letter. */
const nameIn = (element: HTMLElement) =>
  [...element.querySelectorAll('span:not([aria-hidden])')].map((span) => span.textContent).join('')
const riderNames = () => panel().getAllByRole('listitem').map(nameIn)
const selected = () =>
  panel()
    .getAllByRole('button', { pressed: true })
    .filter((button) => button.closest('li'))
    .map(nameIn)
const toggle = () => filter().getByRole('button', { name: 'Filter by power' })
const apply = () => userEvent.click(filter().getByRole('button', { name: 'Filter' }))
const filterRequests = (api: ReturnType<typeof fakeApi>) => api.paths().filter((p) => p.startsWith('/api/power-filter'))

async function openFilter(options: Parameters<typeof fakeApi>[0]) {
  const api = await openApp({ api: fakeApi(options) })
  await screen.findByText('5 riders')
  await userEvent.click(toggle())
  return api
}

test('the riders found move to the top and are selected, and the panel states the level and the period', async () => {
  const api = await openFilter({ found: [4, 5] })
  await userEvent.selectOptions(filter().getByRole('combobox', { name: 'Duration' }), '20 min')
  await userEvent.selectOptions(filter().getByRole('combobox', { name: 'Percentile' }), '75th')
  await userEvent.selectOptions(filter().getByRole('combobox', { name: /^Period/ }), 'Last 6 months')
  await userEvent.click(filter().getByRole('button', { name: 'W' }))
  expect(filterRequests(api)).toEqual([]) // only the Filter button asks
  await apply()
  await waitFor(() => expect(riderNames()).toEqual(['Dan', 'Eli', 'Ada', 'BenNo data', 'Cleo']))
  expect(selected()).toEqual(['Dan', 'Eli'])
  expect(filterRequests(api)).toEqual([
    '/api/power-filter?team=main&season=2026&duration=20min&unit=W&percentile=75&months=6',
  ])
  const status = filter().getByRole('status')
  expect(status).toHaveTextContent('2 of 5 riders found')
  expect(status).toHaveTextContent('Best 20 min above 400 W, the 75th percentile')
  expect(status).toHaveTextContent('24/09/2026 to 24/12/2026')
})

test('reset brings back the order and the riders who were selected', async () => {
  await openFilter({ found: [5] })
  await apply()
  await waitFor(() => expect(selected()).toEqual(['Eli']))
  await userEvent.click(filter().getByRole('button', { name: 'Reset filter' }))
  expect(riderNames()).toEqual(['Ada', 'BenNo data', 'Cleo', 'Dan', 'Eli'])
  expect(selected()).toEqual(['Ada', 'Cleo', 'Dan'])
  expect(filter().getByRole('status')).toBeEmptyDOMElement()
  expect(toggle()).toHaveFocus()
})

test('when nobody is found the roster stays, with a message and a reset button', async () => {
  await openFilter({ found: [] })
  await apply()
  await waitFor(() => expect(filter().getByRole('status')).toHaveTextContent('No riders found'))
  expect(filter().getByRole('status')).toHaveTextContent('24/09/2026 to 24/12/2026')
  expect(riderNames()).toHaveLength(5)
  expect(selected()).toEqual(['Ada', 'Cleo', 'Dan'])
  await userEvent.click(filter().getByRole('button', { name: 'Reset filter' }))
  expect(screen.queryByText('No riders found')).not.toBeInTheDocument()
})

test('when the filter fails the roster stays, with the error, and trying again works', async () => {
  const api = await openFilter({ found: [5] })
  api.fail('/api/power-filter', 'The database is not available.')
  await apply()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The filter could not be applied. The database is not available.',
  )
  expect(riderNames()).toHaveLength(5)
  expect(selected()).toEqual(['Ada', 'Cleo', 'Dan'])
  await userEvent.click(filter().getByRole('button', { name: 'Try again' }))
  expect(toggle()).toHaveFocus() // the button that was clicked is gone
  await waitFor(() => expect(selected()).toEqual(['Eli']))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(toggle()).toHaveFocus()
})

test('when trying again fails too, the keyboard focus is not lost', async () => {
  const api = await openFilter({ found: [5] })
  api.fail('/api/power-filter', 'The database is not available.')
  await apply()
  await screen.findByRole('alert')
  api.fail('/api/power-filter', 'Still not available.')
  await userEvent.click(filter().getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Still not available.'))
  expect(toggle()).toHaveFocus()
})

const reopenPanel = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Close the cyclists panel' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cyclists' }))
  await userEvent.click(toggle())
}

test('after a failure the reopened form shows the choice that Try again sends, not the one before it', async () => {
  const api = await openFilter({ found: [5] })
  await userEvent.selectOptions(filter().getByRole('combobox', { name: 'Duration' }), '20 min')
  await apply()
  await waitFor(() => expect(selected()).toEqual(['Eli']))
  await userEvent.selectOptions(filter().getByRole('combobox', { name: 'Duration' }), '3 h')
  await userEvent.selectOptions(filter().getByRole('combobox', { name: /^Period/ }), 'Last 12 months')
  api.fail('/api/power-filter', 'The database is not available.')
  await apply()
  await screen.findByRole('alert')
  await reopenPanel()
  expect(filter().getByRole('combobox', { name: 'Duration' })).toHaveDisplayValue('3 h')
  expect(filter().getByRole('combobox', { name: /^Period/ })).toHaveDisplayValue('Last 12 months')
  await userEvent.click(filter().getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(filter().getByRole('status')).toHaveTextContent('Best 3 h above'))
  expect(filterRequests(api).at(-1)).toContain('duration=180min&unit=W%2Fkg&percentile=50&months=12')
})

test('another season ends the filter, and its form keeps the choices', async () => {
  await openFilter({ found: [4] })
  await userEvent.selectOptions(filter().getByRole('combobox', { name: 'Duration' }), '3 h')
  await apply()
  await waitFor(() => expect(selected()).toEqual(['Dan']))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Season' }), '2024')
  await screen.findByText('2 riders')
  expect(filter().getByRole('status')).toBeEmptyDOMElement()
  expect(filter().getByRole('combobox', { name: 'Duration' })).toHaveDisplayValue('3 h')
})

test('the filter stays when the panel closes and on another page', async () => {
  const api = await openFilter({ found: [5] })
  await userEvent.selectOptions(filter().getByRole('combobox', { name: 'Duration' }), '3 h')
  await apply()
  await waitFor(() => expect(selected()).toEqual(['Eli']))
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Maps' }))
  await userEvent.click(screen.getByRole('button', { name: 'Close the cyclists panel' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cyclists' }))
  expect(riderNames()[0]).toBe('Eli')
  expect(filter().getByRole('status')).toHaveTextContent('Best 3 h above')
  await userEvent.click(toggle())
  expect(filter().getByRole('combobox', { name: 'Duration' })).toHaveDisplayValue('3 h')
  expect(filterRequests(api)).toHaveLength(1)
})

test('the level is not rounded, so it is the same number as in the radar table', async () => {
  await openFilter({ found: [5], threshold: 17.99 })
  await apply()
  await waitFor(() => expect(filter().getByRole('status')).toHaveTextContent('above 17.99 W/kg'))
})

test('in a past season the form and the result say that the period ends with the season', async () => {
  const api = await openFilter({ found: [6] })
  expect(filter().getByRole('combobox', { name: 'Period to today' })).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Season' }), '2024')
  await screen.findByText('2 riders')
  expect(filter().getByRole('combobox', { name: 'Period to 31/12/2024' })).toBeInTheDocument()
  await apply()
  await waitFor(() => expect(selected()).toEqual(['Finn']))
  expect(filter().getByRole('status')).toHaveTextContent('30/09/2024 to 31/12/2024')
  expect(filterRequests(api)).toEqual([
    '/api/power-filter?team=main&season=2024&duration=5min&unit=W%2Fkg&percentile=50&months=3',
  ])
})

const greyed = () =>
  panel()
    .getAllByRole('listitem')
    .filter((item) => item.querySelector('[aria-disabled]'))
    .map(nameIn)

test('the power filter covers the whole roster, and the class menu only greys', async () => {
  // Dan is a domestique, Eli a sprinter.
  const api = await openFilter({ found: [4, 5] })
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Class' }), 'Sprinter')
  await waitFor(() => expect(greyed()).toEqual(['BenNo data']))
  await apply()
  // Dan was found, so he is selected and not greyed, although he is no sprinter.
  await waitFor(() => expect(riderNames()).toEqual(['Dan', 'Eli', 'Ada', 'BenNo data', 'Cleo']))
  expect(selected()).toEqual(['Dan', 'Eli'])
  expect(greyed()).toEqual(['BenNo data', 'Cleo'])
  // Another class changes neither the order nor the selection, and asks for nothing.
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Class' }), 'All-rounder')
  expect(riderNames()).toEqual(['Dan', 'Eli', 'Ada', 'BenNo data', 'Cleo'])
  expect(selected()).toEqual(['Dan', 'Eli'])
  expect(greyed()).toEqual(['Ada', 'BenNo data'])
  expect(filterRequests(api)).toHaveLength(1)
  await userEvent.click(filter().getByRole('button', { name: 'Reset filter' }))
  expect(selected()).toEqual(['Ada', 'Cleo', 'Dan'])
  expect(screen.getByRole('combobox', { name: 'Class' })).toHaveDisplayValue('All-rounder')
})

test('new dates keep the filter that is applied, and Reset still works', async () => {
  const api = await openFilter({ found: [5] })
  await apply()
  await waitFor(() => expect(selected()).toEqual(['Eli']))
  await userEvent.click(screen.getByRole('button', { name: 'Configure' }))
  fireEvent.change(screen.getByRole('slider'), { target: { value: '4' } })
  await waitFor(() => expect(api.paths().filter((p) => p.startsWith('/api/riders?'))).toHaveLength(2))
  expect(riderNames()[0]).toBe('Eli')
  expect(selected()).toEqual(['Eli'])
  expect(filterRequests(api)).toHaveLength(1)
  await userEvent.click(filter().getByRole('button', { name: 'Reset filter' }))
  expect(selected()).toEqual(['Ada', 'Cleo', 'Dan'])
})

/** Holds back the filter's answer until it is released. */
function holdFilter(api: ReturnType<typeof fakeApi>) {
  const answer = api.fetch.getMockImplementation()!
  let release = () => {}
  const waiting = new Promise<void>((resolve) => (release = resolve))
  api.fetch.mockImplementation(async (path, init) => {
    if (path.startsWith('/api/power-filter')) await waiting
    return answer(path, init)
  })
  return () => act(async () => release())
}

test('new dates and a reopened panel while the filter loads do not lose it', async () => {
  const api = await openFilter({ found: [5] })
  const release = holdFilter(api)
  await userEvent.selectOptions(filter().getByRole('combobox', { name: 'Duration' }), '3 h')
  await apply()
  await reopenPanel()
  expect(filter().getByRole('status')).toHaveTextContent('Filtering...')
  expect(filter().getByRole('combobox', { name: 'Duration' })).toHaveDisplayValue('3 h')
  await userEvent.click(screen.getByRole('button', { name: 'Configure' }))
  fireEvent.change(screen.getByRole('slider'), { target: { value: '4' } })
  await release()
  await waitFor(() => expect(selected()).toEqual(['Eli']))
  expect(filterRequests(api)).toHaveLength(1)
})

test('another season while the filter loads cancels it, and its late answer changes nothing', async () => {
  const api = await openFilter({ found: [6] })
  const release = holdFilter(api)
  await apply()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Season' }), '2024')
  await screen.findByText('2 riders')
  const before = selected()
  await release()
  expect(selected()).toEqual(before)
  expect(filter().getByRole('status')).toBeEmptyDOMElement()
})
