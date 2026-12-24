import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { fakeApi } from '../../test/fakeApi'
import { openApp } from '../../test/openApp'

// The first three riders with rides are selected at first: Ada (1), Cleo (3) and Dan (4).
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
  return () => vi.restoreAllMocks()
})

async function openMaps(api = fakeApi()) {
  await openApp({ path: '/maps', api })
  await screen.findByRole('region', { name: 'Quick Travel' })
  return api
}
const list = () => within(screen.getByRole('region', { name: 'Quick Travel' }))
/** The text of every rider in the list. */
const rows = () => list().getAllByRole('listitem').map((row) => row.textContent)
const map = () => screen.getByRole('region', { name: /locations|routes/ })
const riderButton = (name: string) =>
  within(screen.getByRole('complementary', { name: 'Cyclists' })).findByRole('button', { name: new RegExp(`^${name}`) })
const position = () => screen.getByText(/^Longitude/).textContent

async function openRoutes(day: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Workout Routes' }))
  await pickDay(day)
}

async function pickDay(day: string) {
  const field = screen.getByRole('textbox', { name: 'Day' })
  await userEvent.clear(field)
  await userEvent.type(field, `${day}{Enter}`)
}

test('each selected rider has a marker with name and time, or says there is no location', async () => {
  await openMaps()
  await waitFor(() => expect(rows()).toEqual(['Ada09/12/2026 08:51', 'Cleo08/12/2026 17:05', 'DanNo location']))
  expect(within(map()).getByText('Ada · 09/12/2026 08:51')).toBeInTheDocument()
  expect(within(map()).getByText('Cleo · 08/12/2026 17:05')).toBeInTheDocument()
  expect(within(map()).queryByText(/Dan/)).not.toBeInTheDocument()
})

test('Quick Travel moves the map to the rider, also a second time', async () => {
  await openMaps()
  const travel = await list().findByRole('button', { name: 'Go to Ada, 09/12/2026 08:51' })
  const overview = position()
  await userEvent.click(travel)
  await waitFor(() => expect(position()).toBe('Longitude: 34.7500 | Latitude: 31.2500 | Zoom: 13'))
  await userEvent.click(list().getByRole('button', { name: /^Go to Cleo/ }))
  await waitFor(() => expect(position()).toMatch(/^Longitude: 2\.2500/))
  await userEvent.click(travel)
  await waitFor(() => expect(position()).toMatch(/^Longitude: 34\.7500/))
  expect(position()).not.toBe(overview)
})

test('selecting and removing riders changes the map', async () => {
  await openMaps()
  await list().findByRole('button', { name: /^Go to Ada/ })
  await userEvent.click(await riderButton('Ada'))
  expect(rows()).toEqual(['Cleo08/12/2026 17:05', 'DanNo location'])
  expect(within(map()).queryByText(/Ada/)).not.toBeInTheDocument()
  await userEvent.click(await riderButton('Eli'))
  await waitFor(() => expect(rows()).toEqual(['Cleo08/12/2026 17:05', 'DanNo location', 'EliNo location']))
})

test('without a selected rider the page says what to do', async () => {
  await openMaps()
  for (const name of ['Ada', 'Cleo', 'Dan']) await userEvent.click(await riderButton(name))
  expect(screen.getByText('Select a cyclist')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Quick Travel' })).not.toBeInTheDocument()
})

test('routes of a day: every ride with start and end, a ride without GPS, and a rider who did not ride', async () => {
  await openMaps()
  await userEvent.click(await riderButton('Ben'))
  await openRoutes('9/12/2026')
  await waitFor(() =>
    expect(rows()).toEqual(['AdaStart 08:51Start 15:30', 'CleoNo ride', 'DanNo ride', 'BenStart 09:00, no GPS']),
  )
  expect(screen.getByRole('region', { name: 'Workout routes of 09/12/2026' })).toBeInTheDocument()
  expect(within(map()).getAllByText('Start')).toHaveLength(2)
  expect(within(map()).getAllByText('End')).toHaveLength(2)
})

test('another day never shows the routes of the day before', async () => {
  const api = await openMaps()
  await openRoutes('09/12/2026')
  await list().findByRole('button', { name: 'Go to Ada, Start 08:51' })
  const answer = api.fetch.getMockImplementation()!
  let release = () => {}
  api.fetch.mockImplementationOnce(async (...request) => {
    await new Promise<void>((resolve) => (release = resolve))
    return answer(...request)
  })
  await pickDay('10/12/2026')
  expect(rows()).toEqual(['Ada', 'Cleo', 'Dan'])
  expect(within(map()).queryByText('Start')).not.toBeInTheDocument()
  expect(list().getByRole('status')).toHaveTextContent('Loading data...')
  release()
  await waitFor(() => expect(rows()).toEqual(['AdaNo ride', 'CleoStart 10:00', 'DanNo ride']))
})

test('a failed request says why, and Try again loads it', async () => {
  const api = fakeApi()
  api.fail('/api/maps/locations', 'Database unavailable')
  await openMaps(api)
  expect(await screen.findByText('Database unavailable')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await list().findByRole('button', { name: /^Go to Ada/ })).toBeInTheDocument()
  expect(screen.queryByText('Database unavailable')).not.toBeInTheDocument()
})
