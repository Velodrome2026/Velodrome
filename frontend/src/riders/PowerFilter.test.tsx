import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { fakeApi } from '../test/fakeApi'
import { openApp } from '../test/openApp'

const panel = () => within(screen.getByRole('complementary', { name: 'Cyclists' }))
const filter = () => within(panel().getByRole('group', { name: 'Filter by power' }))
const riderNames = () => panel().getAllByRole('listitem').map((item) => item.textContent)
const selected = () =>
  panel()
    .getAllByRole('button', { pressed: true })
    .filter((button) => button.closest('li'))
    .map((button) => button.textContent)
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
  await waitFor(() => expect(selected()).toEqual(['Eli']))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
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
