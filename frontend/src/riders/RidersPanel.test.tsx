import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { fakeApi } from '../test/fakeApi'
import { openApp } from '../test/openApp'

const panel = () => within(screen.getByRole('complementary', { name: 'Cyclists' }))
const riderNames = () => panel().getAllByRole('listitem').map((item) => item.textContent)
const riderButton = (name: string) => panel().getByRole('button', { name: new RegExp(`^${name}`) })
const selected = () =>
  panel()
    .getAllByRole('listitem')
    .map((item) => within(item).getByRole('button', { name: /^(?!Pin )/ }))
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent)
const team = () => screen.getByRole('combobox', { name: 'Team' })
const season = () => screen.getByRole('combobox', { name: 'Season' })
const goTo = (page: string) =>
  userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: page }))

test('opens on the current season with three riders selected', async () => {
  await openApp()
  await screen.findByText('5 riders')
  expect(season()).toHaveValue('2026')
  expect(team()).toHaveDisplayValue('NSN Cycling Team')
  expect(selected()).toEqual(['Ada', 'Cleo', 'Dan'])
  expect(screen.getByRole('heading', { name: 'Trainings Total' })).toBeInTheDocument()
})

test('a click selects or deselects a rider, and the page follows', async () => {
  await openApp()
  await screen.findByText('5 riders')
  await userEvent.click(riderButton('Eli'))
  expect(selected()).toEqual(['Ada', 'Cleo', 'Dan', 'Eli'])
  for (const name of ['Ada', 'Cleo', 'Dan', 'Eli']) await userEvent.click(riderButton(name))
  expect(selected()).toEqual([])
  expect(screen.getByText('Select a cyclist')).toBeInTheDocument()
})

test('a rider without rides in the dates is marked, and says why', async () => {
  await openApp()
  await screen.findByText('5 riders')
  expect(riderButton('Ben')).toHaveTextContent('No data')
  expect(riderButton('Ben').title).toMatch(/^Ben: no rides from \d\d\/\d\d\/\d{4} to \d\d\/\d\d\/\d{4}$/)
  expect(riderButton('Ada')).not.toHaveTextContent('No data')
})

test('team, season, riders and order stay when moving between pages', async () => {
  const api = await openApp()
  await screen.findByText('5 riders')
  await userEvent.selectOptions(season(), '2024')
  await screen.findByText('2 riders')
  await userEvent.click(riderButton('Finn'))
  await userEvent.click(screen.getByRole('button', { name: 'Sort riders' }))
  await userEvent.click(screen.getByRole('button', { name: 'Sort by Name Z-A' }))
  // The Maps page loads its own data each time. The panel's data is not loaded again.
  const panelRequests = () => api.requests().filter(({ path }) => !path.startsWith('/api/maps/')).length
  const before = panelRequests()
  for (const page of ['Maps', 'Dashboard', 'Help', 'Maps']) await goTo(page)
  expect(season()).toHaveValue('2024')
  expect(team()).toHaveDisplayValue('Israel - Premier Tech (2023-2024)')
  expect(riderNames()).toEqual(['Finn', 'Dan'])
  expect(selected()).toEqual(['Finn', 'Dan'])
  expect(panelRequests()).toBe(before)
})

test('choices made while a roster is loading are not lost, and a late answer changes nothing', async () => {
  const api = await openApp()
  await screen.findByText('5 riders')
  api.hold()
  await userEvent.selectOptions(season(), '2024')
  await userEvent.selectOptions(season(), '2023')
  expect(season()).toHaveValue('2023')
  await act(async () => api.release('main 2023'))
  await waitFor(() => expect(riderNames()).toEqual(['Gus']))
  await act(async () => api.release('main 2024'))
  expect(riderNames()).toEqual(['Gus'])
  expect(season()).toHaveValue('2023')
})

test('an earlier team name opens its newest season', async () => {
  await openApp()
  await screen.findByText('5 riders')
  await userEvent.selectOptions(team(), 'Israel - Premier Tech (2023-2024)')
  expect(season()).toHaveValue('2024')
  await userEvent.selectOptions(team(), 'NSN Development Team')
  await waitFor(() => expect(riderNames()).toEqual(['Hal', 'Ido']))
  expect(season()).toHaveValue('2026')
})

test('sorting by selected puts selected riders first', async () => {
  await openApp()
  await screen.findByText('5 riders')
  const button = screen.getByRole('button', { name: 'Sort riders' })
  await userEvent.click(button)
  await userEvent.click(screen.getByRole('button', { name: 'Sort by Selected' }))
  expect(riderNames()).toEqual(['Ada', 'Cleo', 'Dan', 'BenNo data', 'Eli'])
  expect(button).toHaveFocus()
  await userEvent.click(button)
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('button', { name: 'Sort by Selected' })).not.toBeInTheDocument()
})

test('the panel closes and reopens with the same choice, and the focus follows', async () => {
  await openApp()
  await screen.findByText('5 riders')
  await userEvent.click(riderButton('Ada'))
  await userEvent.click(screen.getByRole('button', { name: 'Close the cyclists panel' }))
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  const reopen = screen.getByRole('button', { name: 'Cyclists' })
  expect(reopen).toHaveFocus()
  await userEvent.click(reopen)
  expect(selected()).toEqual(['Cleo', 'Dan'])
  expect(screen.getByRole('button', { name: 'Close the cyclists panel' })).toHaveFocus()
})

test.each(['teams', 'roster'])('when the %s request fails, the panel says so and can try again', async (request) => {
  const api = fakeApi()
  if (request === 'teams') api.fail('/api/teams', 'The database is not available.')
  await openApp({ api })
  if (request === 'roster') {
    await screen.findByText('5 riders')
    api.fail('/api/riders', 'The database is not available.')
    await userEvent.selectOptions(season(), '2024')
  }
  expect(await screen.findByRole('alert')).toHaveTextContent('The database is not available.')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText(request === 'teams' ? '5 riders' : '2 riders')).toBeInTheDocument()
})

// --- Pins

const pin = (name: string) => panel().getByRole('button', { name: `Pin ${name}` })

test('a pinned rider moves to the top, is not selected by it, and the focus stays on the pin', async () => {
  const api = await openApp({ api: fakeApi([4]) })
  await screen.findByText('5 riders')
  expect(riderNames()).toEqual(['Dan', 'Ada', 'BenNo data', 'Cleo', 'Eli'])
  await userEvent.click(pin('Eli'))
  expect(riderNames()).toEqual(['Dan', 'Eli', 'Ada', 'BenNo data', 'Cleo'])
  expect(pin('Eli')).toHaveAttribute('aria-pressed', 'true')
  expect(pin('Eli')).toHaveFocus()
  expect(selected()).toEqual(['Dan', 'Ada', 'Cleo'])
  await userEvent.click(pin('Dan'))
  expect(riderNames()).toEqual(['Eli', 'Ada', 'BenNo data', 'Cleo', 'Dan'])
  expect(api.storedPins()).toEqual([5])
})

test('pins stay on top in another order, season and page, and when the panel reopens', async () => {
  const api = await openApp({ api: fakeApi([6, 1]) })
  await screen.findByText('5 riders')
  await userEvent.click(screen.getByRole('button', { name: 'Sort riders' }))
  await userEvent.click(screen.getByRole('button', { name: 'Sort by Name Z-A' }))
  expect(riderNames()).toEqual(['Ada', 'Eli', 'Dan', 'Cleo', 'BenNo data'])
  await userEvent.selectOptions(season(), '2024')
  await screen.findByText('2 riders')
  await userEvent.click(pin('Dan'))
  await userEvent.click(pin('Finn'))
  await goTo('Maps')
  await userEvent.click(screen.getByRole('button', { name: 'Close the cyclists panel' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cyclists' }))
  expect(riderNames()).toEqual(['Dan', 'Finn'])
  expect(pin('Dan')).toHaveAttribute('aria-pressed', 'true')
  expect(pin('Finn')).toHaveAttribute('aria-pressed', 'false')
  expect(api.requests().filter(({ path }) => path === '/api/pins')).toHaveLength(1)
})

test.each([
  { stored: [], name: 'Eli', says: 'Eli could not be pinned. The database is not available.' },
  { stored: [5], name: 'Eli', says: 'Eli could not be unpinned. The database is not available.' },
])('when a change is not saved the rider moves back: $says', async ({ stored, name, says }) => {
  const api = await openApp({ api: fakeApi(stored) })
  await screen.findByText('5 riders')
  const before = riderNames()
  api.fail('/api/pins/5', 'The database is not available.')
  await userEvent.click(pin(name))
  expect(await screen.findByRole('alert')).toHaveTextContent(says)
  expect(riderNames()).toEqual(before)
  await userEvent.click(pin(name))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(riderNames()).not.toEqual(before)
})

test('every change that is not saved is reported, but not on a roster without the rider', async () => {
  const api = await openApp()
  await screen.findByText('5 riders')
  for (const path of ['/api/pins/5', '/api/pins/4']) api.fail(path, 'The database is not available.')
  await userEvent.click(pin('Eli'))
  await userEvent.click(pin('Dan'))
  expect(screen.getByRole('alert')).toHaveTextContent(/Eli could not be pinned.*Dan could not be pinned/)
  await userEvent.selectOptions(season(), '2024') // has Dan, not Eli
  await screen.findByText('2 riders')
  expect(screen.getByRole('alert')).toHaveTextContent(/^Dan could not be pinned/)
})

test('the second click of a double click does not pin the rider who moved under the pointer', async () => {
  const api = await openApp()
  await screen.findByText('5 riders')
  fireEvent.click(pin('Eli'), { detail: 1 })
  fireEvent.click(pin('Dan'), { detail: 2 })
  await waitFor(() => expect(api.storedPins()).toEqual([5]))
  expect(riderNames()[0]).toBe('Eli')
  expect(pin('Dan')).toHaveAttribute('aria-pressed', 'false')
})

test('when pins can not be loaded, the list works without them and can try again', async () => {
  const api = fakeApi([5])
  api.fail('/api/pins', 'The database is not available.')
  await openApp({ api })
  await screen.findByText('5 riders')
  expect(screen.getByRole('alert')).toHaveTextContent('Pinned riders could not be loaded.')
  expect(panel().queryByRole('button', { name: /^Pin / })).not.toBeInTheDocument()
  await userEvent.click(riderButton('Eli'))
  expect(selected()).toContain('Eli')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(riderNames()[0]).toBe('Eli'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
