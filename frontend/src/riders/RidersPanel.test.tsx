import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { fakeApi } from '../test/fakeApi'
import { openApp } from '../test/openApp'

const panel = () => within(screen.getByRole('complementary', { name: 'Cyclists' }))
/** Without the class letter. */
const nameIn = (element: HTMLElement) =>
  [...element.querySelectorAll('span:not([aria-hidden])')].map((span) => span.textContent).join('')
const riderNames = () => panel().getAllByRole('listitem').map(nameIn)
const riderButton = (name: string) => panel().getByRole('button', { name: new RegExp(`^${name}`) })
const selected = () =>
  panel()
    .getAllByRole('listitem')
    .map((item) => within(item).getByRole('button', { name: /^(?!Pin )/ }))
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map(nameIn)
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

const clear = () => panel().getByRole('button', { name: 'Clear selected riders' })

test('Clear deselects everyone, keeps the focus, and can not be used again until a rider is selected', async () => {
  await openApp()
  await screen.findByText('5 riders')
  expect(clear()).toHaveTextContent(/^Clear$/)
  expect(clear()).not.toHaveAttribute('aria-disabled')
  await userEvent.click(clear())
  expect(selected()).toEqual([])
  expect(clear().parentElement).toHaveTextContent('0 selected')
  expect(screen.getByText('Select a cyclist')).toBeInTheDocument()
  expect(clear()).toHaveFocus()
  expect(clear()).toHaveAttribute('aria-disabled', 'true')
  await userEvent.keyboard('{Enter}')
  expect(selected()).toEqual([])
  await goTo('Maps')
  expect(screen.getByText('Select a cyclist')).toBeInTheDocument()
  await userEvent.click(riderButton('Eli'))
  expect(selected()).toEqual(['Eli'])
  expect(clear()).not.toHaveAttribute('aria-disabled')
})

test('Clear also deselects riders of other classes, and keeps the class, the order and the pins', async () => {
  const api = await openApp({ api: fakeApi({ coachPins: [4] }) })
  await waitFor(() => expect(badges()).toContain('S Ada'))
  await userEvent.selectOptions(classMenu(), 'Sprinter')
  const order = riderNames()
  await userEvent.click(clear())
  expect(selected()).toEqual([])
  expect(greyed()).toEqual(['Dan', 'BenNo data', 'Cleo'])
  expect(classMenu()).toHaveDisplayValue('Sprinter')
  expect(team()).toHaveDisplayValue('NSN Cycling Team')
  expect(season()).toHaveValue('2026')
  expect(riderNames()).toEqual(order)
  expect(api.storedPins()).toEqual([4])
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
  const requests = api.paths().length
  for (const page of ['Maps', 'Dashboard', 'Help', 'Maps']) await goTo(page)
  expect(season()).toHaveValue('2024')
  expect(team()).toHaveDisplayValue('Israel - Premier Tech (2023-2024)')
  expect(riderNames()).toEqual(['Finn', 'Dan'])
  expect(selected()).toEqual(['Finn', 'Dan'])
  expect(api.paths()).toHaveLength(requests)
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

// --- Classes

const classMenu = () => screen.getByRole('combobox', { name: 'Class' })
/** Each rider with their badge: "S Ada". */
const badges = () =>
  panel()
    .getAllByRole('listitem')
    .map((item) => `${item.querySelector('[data-class]')?.textContent ?? '-'} ${nameIn(item)}`)
const greyed = () =>
  panel()
    .getAllByRole('listitem')
    .filter((item) => item.querySelector('[aria-disabled]'))
    .map(nameIn)

test('each rider has a badge with a text, except one without rides', async () => {
  await openApp()
  await screen.findByText('5 riders')
  await waitFor(() => expect(badges()).toEqual(['S Ada', '- BenNo data', 'A Cleo', 'D Dan', 'S Eli']))
  expect(riderButton('Ada').title).toBe('Ada: Sprinter')
  expect(riderButton('Cleo')).toHaveAccessibleDescription('Cleo: All-rounder: puncher, time trialist')
  expect(greyed()).toEqual([])
  await userEvent.selectOptions(season(), '2024')
  await waitFor(() => expect(badges()).toEqual(['C Dan', 'D Finn']))
})

test('a class greys the other riders, who can be removed but not added', async () => {
  await openApp()
  await waitFor(() => expect(badges()[0]).toBe('S Ada'))
  const order = riderNames()
  await userEvent.selectOptions(classMenu(), 'Domestique')
  // Ada and Cleo are selected, so they stay as they are.
  expect(greyed()).toEqual(['BenNo data', 'Eli'])
  expect([riderNames(), selected()]).toEqual([order, ['Ada', 'Cleo', 'Dan']])
  await userEvent.click(riderButton('Eli'))
  expect(selected()).toEqual(['Ada', 'Cleo', 'Dan'])
  await userEvent.click(riderButton('Ada'))
  expect(selected()).toEqual(['Cleo', 'Dan'])
  expect(greyed()).toEqual(['Ada', 'BenNo data', 'Eli'])
  expect(riderButton('Ada')).toHaveFocus()
  await userEvent.selectOptions(classMenu(), 'No class filter')
  expect(greyed()).toEqual([])
})

test('the class filter stays on another season and page, and says when nobody matches', async () => {
  await openApp()
  await waitFor(() => expect(badges()[0]).toBe('S Ada'))
  await userEvent.selectOptions(classMenu(), 'Sprinter')
  expect(screen.queryByText(/^No sprinter from/)).not.toBeInTheDocument()
  await userEvent.selectOptions(season(), '2024')
  expect(await screen.findByText(/^No sprinter from \d\d\/\d\d\/\d{4} to \d\d\/\d\d\/\d{4}\.$/)).toBeInTheDocument()
  expect(greyed()).toEqual(['Finn'])
  await goTo('Maps')
  expect(classMenu()).toHaveDisplayValue('Sprinter')
})

test('a late answer with the classes of an earlier season changes nothing', async () => {
  const api = await openApp()
  await screen.findByText('5 riders')
  api.hold()
  await userEvent.selectOptions(season(), '2024')
  await userEvent.selectOptions(season(), '2026')
  await act(async () => api.release('main 2026'))
  await act(async () => api.release('classes main 2024'))
  expect(badges()[3]).toBe('- Dan')
  await act(async () => api.release('classes main 2026'))
  expect(badges()[3]).toBe('D Dan')
})

test('when the classes can not be loaded, the list works without them and can try again', async () => {
  const api = fakeApi()
  api.fail('/api/rider-classes', 'The database is not available.')
  await openApp({ api })
  await screen.findByText('5 riders')
  const message = 'Rider classes could not be loaded. The database is not available.'
  expect(screen.getByRole('alert')).toHaveTextContent(message)
  await userEvent.selectOptions(classMenu(), 'Sprinter')
  expect(greyed()).toEqual([])
  await userEvent.click(riderButton('Eli'))
  expect(selected()).toContain('Eli')
  // Only the classes: a problem with the riders must not take the list away.
  const rosterRequests = () => api.paths().filter((path) => path.startsWith('/api/riders?')).length
  const before = rosterRequests()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(badges()[0]).toBe('S Ada'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(greyed()).toEqual(['BenNo data'])
  expect(rosterRequests()).toBe(before)
})

test('while the classes of new dates load, nothing is said about them yet', async () => {
  const api = await openApp()
  await waitFor(() => expect(badges()[0]).toBe('S Ada'))
  await userEvent.selectOptions(classMenu(), 'Puncher')
  const noPuncher = () => screen.queryByText(/^No puncher from/)
  const before = noPuncher()?.textContent
  expect(before).toBeDefined()
  await userEvent.click(screen.getByRole('button', { name: 'Configure' }))
  api.hold()
  fireEvent.change(screen.getByRole('slider'), { target: { value: '4' } })
  expect(noPuncher()).not.toBeInTheDocument()
  // The badges and the greying stay, so the list doesn't flicker with every step of the slider.
  expect(badges()[0]).toBe('S Ada')
  expect(greyed()).toEqual(['BenNo data', 'Eli'])
  await waitFor(() => api.release('classes main 2026'))
  await waitFor(() => expect(noPuncher()).toBeInTheDocument())
  expect(noPuncher()?.textContent).not.toBe(before)
})

test('a rider without rides never shows a badge', async () => {
  // While new dates load, the class can be newer than the riders.
  const classes = [1, 2].map((rider_id) => ({ rider_id, rider_class: 'climber' as const, strengths: [] }))
  await openApp({ api: fakeApi({ classes: { 'main 2026': classes } }) })
  await waitFor(() => expect(badges().slice(0, 2)).toEqual(['C Ada', '- BenNo data']))
})

// --- Pins

const pin = (name: string) => panel().getByRole('button', { name: `Pin ${name}` })

test('a pinned rider moves to the top, is not selected by it, and the focus stays on the pin', async () => {
  const api = await openApp({ api: fakeApi({ coachPins: [4] }) })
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
  const api = await openApp({ api: fakeApi({ coachPins: [6, 1] }) })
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
  const api = await openApp({ api: fakeApi({ coachPins: stored }) })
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
  const api = fakeApi({ coachPins: [5] })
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
