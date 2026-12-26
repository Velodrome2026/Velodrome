import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { fakeApi } from '../../test/fakeApi'
import { openApp } from '../../test/openApp'

type Api = ReturnType<typeof fakeApi>

async function open(api: Api = fakeApi(), as: 'coach' | 'admin' = 'coach') {
  cleanup()
  await openApp({ api, as })
  await screen.findByText('5 riders')
  await click('Configure')
  return api
}

const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const views = () => within(screen.getByRole('group', { name: 'Views' }))
/** The tabs in order, the open one with a star. */
const tabs = () =>
  views()
    .queryAllByRole('button')
    .filter((button) => button.hasAttribute('aria-pressed'))
    .map((tab) => tab.textContent + (tab.getAttribute('aria-pressed') === 'true' ? '*' : ''))
const charts = () =>
  screen
    .getAllByRole('button', { pressed: true })
    .filter((button) => button.closest('li') && button.closest('section[aria-label=Configuration]'))
    .map((chip) => chip.textContent)
const shownIn = (api: Api, name: string) =>
  api.storedViews().find((view) => view.name === name)?.shown.map((chart) => chart.basic)
const alert = () => views().getByRole('alert')
const updateButton = () => views().queryByRole('button', { name: 'Update view' })

async function typeName(name: string) {
  const field = views().getByRole('textbox')
  await userEvent.clear(field)
  await userEvent.type(field, `${name}{Enter}`)
}

async function saveAs(name: string) {
  await click('Save current view')
  await typeName(name)
}

async function choose(view: string, action: 'Rename' | 'Delete') {
  await click(`Options: ${view}`)
  await click(action)
}

const confirmDelete = () => userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

/** "First" holds the three charts of a first visit; "Distance", which is open, also Distance Trend. */
async function openWithTwoViews() {
  const api = await open()
  await saveAs('First')
  await click('Distance Trend')
  await saveAs('Distance')
  expect(tabs()).toEqual(['First', 'Distance*'])
  return api
}

test('a saved view is open, and is still there after a reload', async () => {
  const api = await open()
  expect(tabs()).toEqual([])
  await saveAs('  Climbing ')
  expect(tabs()).toEqual(['Climbing*'])
  expect(views().queryByRole('textbox')).not.toBeInTheDocument()
  expect(shownIn(api, 'Climbing')).toEqual(['trainings-total', 'average-ride-temperature', 'climb-trend'])
  expect(api.storedViews()[0].available).toHaveLength(21)
  await open(api)
  expect(tabs()).toEqual(['Climbing*'])
})

test('opening a view replaces the charts and keeps the tab order and the layout', async () => {
  await openWithTwoViews()
  await click('Three charts per row')
  await click('First')
  expect(tabs()).toEqual(['First*', 'Distance'])
  expect(charts()).toEqual(['Trainings Total', 'Average Ride Temperature', 'Climb Trend'])
  expect(screen.getByRole('button', { name: 'Three charts per row' })).toHaveAttribute('aria-pressed', 'true')
  await click('Distance')
  expect(tabs()).toEqual(['First', 'Distance*'])
  expect(charts()).toContain('Distance Trend')
})

test('an open view can be updated after its charts change, and the change survives a reload', async () => {
  const api = await openWithTwoViews()
  expect(updateButton()).not.toBeInTheDocument()
  await click('Climb Trend')
  await userEvent.click(updateButton()!)
  await waitFor(() => expect(updateButton()).not.toBeInTheDocument())
  expect(shownIn(api, 'Distance')).toEqual(['distance-trend', 'trainings-total', 'average-ride-temperature'])
  await open(api)
  expect(tabs()).toEqual(['First', 'Distance*'])
  await click('First')
  await click('Distance')
  expect(charts()).toEqual(['Trainings Total', 'Average Ride Temperature', 'Distance Trend'])
})

test('clicking the open view closes it and keeps the charts, and opening it again brings its own back', async () => {
  const api = await openWithTwoViews()
  await click('Distance Trend')
  const changed = charts()
  await click('Distance')
  expect(tabs()).toEqual(['First', 'Distance'])
  expect(charts()).toEqual(changed)
  expect(updateButton()).not.toBeInTheDocument()
  await open(api)
  expect(tabs()).toEqual(['First', 'Distance'])
  await click('Distance')
  expect(tabs()).toEqual(['First', 'Distance*'])
  expect(charts()).toContain('Distance Trend')
})

test('renaming keeps the place, and does not save changed charts', async () => {
  const api = await openWithTwoViews()
  await click('First')
  await click('Climb Trend')
  await choose('First', 'Rename')
  expect(views().getByRole('textbox', { name: 'New name for First' })).toHaveValue('First')
  await typeName('Climbing')
  expect(tabs()).toEqual(['Climbing*', 'Distance'])
  expect(shownIn(api, 'Climbing')).toContain('climb-trend')
  expect(updateButton()).toBeInTheDocument()
})

test('a name that is used is refused, for a new view and when renaming', async () => {
  const api = await openWithTwoViews()
  await saveAs('FIRST')
  expect(alert()).toHaveTextContent('You already use this name. Choose another one.')
  expect(views().getByRole('textbox')).toHaveValue('FIRST')
  await click('Cancel')
  expect(views().queryByRole('alert')).not.toBeInTheDocument()
  await choose('Distance', 'Rename')
  await typeName('First')
  expect(alert()).toHaveTextContent('You already use this name.')
  expect(tabs()).toEqual(['First', 'Distance*'])
  expect(api.storedViews().map((view) => view.name)).toEqual(['First', 'Distance'])
})

test('a name of only spaces is not sent', async () => {
  const api = await open()
  await saveAs('   ')
  expect(views().getByRole('textbox')).toBeInvalid()
  expect(api.storedViews()).toEqual([])
})

test('deleting asks first, and the charts stay', async () => {
  const api = await openWithTwoViews()
  const before = charts()
  await choose('Distance', 'Delete')
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(tabs()).toEqual(['First', 'Distance*'])
  await choose('Distance', 'Delete')
  await confirmDelete()
  expect(tabs()).toEqual(['First'])
  expect(charts()).toEqual(before)
  await open(api)
  expect(tabs()).toEqual(['First'])
})

test('deleting another view leaves the open one open', async () => {
  await openWithTwoViews()
  await choose('First', 'Delete')
  await confirmDelete()
  expect(tabs()).toEqual(['Distance*'])
})

test('a save, update or delete that fails says so and changes nothing', async () => {
  const api = await openWithTwoViews()
  const { view_id } = api.storedViews()[1]
  const before = api.storedViews()
  const down = 'The database is not available.'

  api.fail('/api/views', down)
  await saveAs('Third')
  expect(alert()).toHaveTextContent(down)
  await click('Cancel')

  await click('Climb Trend')
  api.fail(`/api/views/${view_id}`, down)
  await userEvent.click(updateButton()!)
  expect(alert()).toHaveTextContent(`"Distance" was not updated. ${down}`)
  expect(updateButton()).toBeEnabled()

  api.fail(`/api/views/${view_id}`, down)
  await choose('Distance', 'Delete')
  await confirmDelete()
  expect(alert()).toHaveTextContent(`"Distance" was not deleted. ${down}`)

  expect(tabs()).toEqual(['First', 'Distance*'])
  expect(api.storedViews()).toEqual(before)
})

test('while a view is being saved, nothing can be saved again', async () => {
  const api = await open()
  await click('Save current view')
  await userEvent.type(views().getByRole('textbox'), 'Slow')
  let answer: (response: Response) => void = () => {}
  api.fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  await click('Save')
  expect(views().getByRole('button', { name: 'Save' })).toBeDisabled()
  expect(views().getByRole('button', { name: 'Save current view' })).toBeDisabled()
  expect(tabs()).toEqual([])
  answer(new Response(JSON.stringify({ view_id: 1, name: 'Slow', shown: [], available: [] }), { status: 201 }))
  await waitFor(() => expect(tabs()).toEqual(['Slow*']))
})

test('a view with a graph that is gone still opens', async () => {
  const api = await openWithTwoViews()
  api.storedViews()[0].shown.unshift({ basic: null, graph_id: 9 })
  await open(api)
  await click('First')
  expect(charts()).toEqual(['Trainings Total', 'Average Ride Temperature', 'Climb Trend'])
  expect(updateButton()).not.toBeInTheDocument()
})

test('when the views can not be loaded the charts still work, and trying again helps', async () => {
  const api = await openWithTwoViews()
  api.fail('/api/views', 'The database is not available.')
  await open(api)
  expect(alert()).toHaveTextContent('The database is not available.')
  expect(views().queryByRole('button', { name: 'Save current view' })).not.toBeInTheDocument()
  await click('Climb Trend')
  expect(charts()).not.toContain('Climb Trend')
  await click('Try again')
  await waitFor(() => expect(tabs()).toEqual(['First', 'Distance*']))
})

test('another user sees only their own views', async () => {
  const api = await openWithTwoViews()
  await open(api, 'admin')
  expect(tabs()).toEqual([])
  await saveAs('First')
  expect(tabs()).toEqual(['First*'])
  await open(api, 'coach')
  expect(tabs()).toEqual(['First', 'Distance*'])
})

test('a save that fails while the panel is closed still says so', async () => {
  const api = await open()
  await click('Save current view')
  await userEvent.type(views().getByRole('textbox'), 'Slow')
  let answer: (response: Response) => void = () => {}
  api.fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  await click('Save')
  await click('Configure')
  expect(screen.queryByRole('region', { name: 'Configuration' })).not.toBeInTheDocument()
  answer(new Response(JSON.stringify({ detail: 'The database is not available.' }), { status: 503 }))
  await click('Configure')
  expect(await views().findByRole('alert')).toHaveTextContent('The database is not available.')
  expect(views().getByRole('textbox')).toHaveValue('Slow')
})

test('a view that was saved although the answer got lost gets its tab', async () => {
  const api = await openWithTwoViews()
  const save = api.fetch.getMockImplementation()!
  api.fetch.mockImplementationOnce(async (path, init) => {
    await save(path, init)
    throw new TypeError('Failed to fetch')
  })
  await saveAs('Third')
  expect(await views().findByRole('alert')).toHaveTextContent('The server could not be reached.')
  expect(tabs()).toEqual(['First', 'Distance*', 'Third'])
})

test('a view that was deleted elsewhere loses its tab at the first try', async () => {
  const api = await openWithTwoViews()
  const { view_id } = api.storedViews()[1]
  const token = new Headers(api.fetch.mock.lastCall![1]!.headers)
  await api.fetch(`/api/views/${view_id}`, { method: 'DELETE', headers: token })
  await choose('Distance', 'Delete')
  await confirmDelete()
  expect(await views().findByRole('alert')).toHaveTextContent("This item doesn't exist any more.")
  expect(tabs()).toEqual(['First'])
})
