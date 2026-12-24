import { act, screen, waitFor, within } from '@testing-library/react'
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
    .map((item) => within(item).getByRole('button'))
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
  expect(riderButton('Ben').title).toMatch(/^No rides from \d\d\/\d\d\/\d{4} to \d\d\/\d\d\/\d{4}$/)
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
