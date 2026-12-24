import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { getPins, setToken } from '../api'
import { SavedItemsProvider } from '../saved/SavedItemsProvider'
import { useSavedItems } from '../saved/savedItems'
import { ACCOUNTS, fakeApi, PASSWORD, tokenOf } from '../test/fakeApi'
import { openApp } from '../test/openApp'

const TOKEN_KEY = 'velodrome.token'
const loginPage = () => screen.queryByRole('heading', { name: 'Sign in to Velodrome' })
const expiredNotice = () => screen.queryByText(/Session expired/)
const season = () => screen.getByRole('combobox', { name: 'Season' })
const charts = () =>
  screen.queryAllByRole('region').filter((region) => region.getAttribute('aria-label') !== 'Configuration').length

async function signIn(role: keyof typeof ACCOUNTS, password = PASSWORD) {
  await userEvent.clear(screen.getByLabelText('Email'))
  await userEvent.type(screen.getByLabelText('Email'), ACCOUNTS[role].email)
  await userEvent.clear(screen.getByLabelText('Password'))
  await userEvent.type(screen.getByLabelText('Password'), password)
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

async function logOut() {
  await userEvent.click(screen.getByRole('button', { name: 'Logout' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Logout' }))
}

/** What the browser does in this tab when another tab changes the token. */
function changeInOtherTab(token: string | null) {
  if (token === null) localStorage.removeItem(TOKEN_KEY)
  else localStorage.setItem(TOKEN_KEY, JSON.stringify(token))
  act(() => void window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY })))
}

// --- Signing in

test('a first visit shows the login page, says nothing about a session, and asks the server nothing', async () => {
  const api = await openApp({ as: null })
  expect(loginPage()).toBeInTheDocument()
  expect(document.title).toBe('Sign in - Velodrome')
  expect(expiredNotice()).not.toBeInTheDocument()
  expect(screen.queryByRole('banner')).not.toBeInTheDocument()
  expect(api.fetch).not.toHaveBeenCalled()
})

test('signing in opens the page that was asked for', async () => {
  await openApp({ as: null, path: '/maps' })
  await signIn('coach')
  expect(await screen.findByRole('heading', { level: 1, name: 'Maps' })).toBeInTheDocument()
  expect(screen.getByText('Noa Bar')).toBeInTheDocument()
})

test('a refused sign-in shows one message, keeps the email, and can be tried again', async () => {
  const api = await openApp({ as: null })
  await signIn('coach', 'wrong')
  expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.')
  expect(expiredNotice()).not.toBeInTheDocument()
  expect(screen.getByLabelText('Email')).toHaveValue(ACCOUNTS.coach.email)
  api.fail('/api/auth/login', "Your account is waiting for an admin's approval.")
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("Your account is waiting for an admin's approval.")
  await signIn('coach')
  expect(await screen.findByRole('banner')).toBeInTheDocument()
})

test('every request after signing in carries the token, and saved items are asked for once', async () => {
  const api = await openApp({ as: null })
  await signIn('coach')
  await screen.findByText('5 riders')
  await waitFor(() => expect(api.summaries).toHaveLength(3)) // the three charts of a first visit
  const [login, ...others] = api.requests()
  expect(login).toEqual({ path: '/api/auth/login', token: null })
  expect(others.map((request) => request.path).toSorted()).toEqual(
    [
      '/api/graphs', '/api/pins', '/api/rider-classes', '/api/riders', ...Array(3).fill('/api/summary'), '/api/teams',
      '/api/views',
    ],
  )
  expect(new Set(others.map((request) => request.token))).toEqual(new Set([tokenOf(ACCOUNTS.coach)]))
})

// --- Staying signed in

test('when the server can not be reached on a reload, the user can try again and is not signed out', async () => {
  const api = fakeApi()
  api.fail('/api/auth/me', 'The database is not available.')
  const opened = openApp({ api })
  expect(await screen.findByRole('alert')).toHaveTextContent('The database is not available.')
  expect(loginPage()).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await opened
  expect(screen.getByText('Noa Bar')).toBeInTheDocument()
})

test('a token that ended before the app was opened leads to the login page, which says so', async () => {
  localStorage.setItem(TOKEN_KEY, JSON.stringify(tokenOf(ACCOUNTS.coach)))
  const api = fakeApi()
  api.expire('coach')
  await openApp({ as: null, api })
  await waitFor(() => expect(expiredNotice()).toBeInTheDocument())
  expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
})

test('a token that is refused for another reason leads to the login page, without "Session expired"', async () => {
  localStorage.setItem(TOKEN_KEY, JSON.stringify('token of a deactivated account'))
  await openApp({ as: null })
  await waitFor(() => expect(loginPage()).toBeInTheDocument())
  expect(expiredNotice()).not.toBeInTheDocument()
  expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
})

test('a request cancelled while its refusal arrives does not end the session', async () => {
  const whenRefused = vi.fn()
  setToken('any token', whenRefused)
  const controller = new AbortController()
  const refusal = new Response(null, { status: 401 })
  refusal.json = async () => {
    controller.abort()
    throw controller.signal.reason
  }
  vi.stubGlobal('fetch', async () => refusal)
  await expect(getPins(controller.signal)).rejects.toThrow()
  expect(whenRefused).not.toHaveBeenCalled()
})

test('a session that ends while the app is open leads to the login page, and back to the same page', async () => {
  const api = await openApp({ path: '/maps' })
  await screen.findByText('5 riders')
  api.expire('coach')
  await userEvent.selectOptions(season(), '2024')
  await waitFor(() => expect(expiredNotice()).toBeInTheDocument())
  expect(screen.queryByText('5 riders')).not.toBeInTheDocument()

  await signIn('coach', 'wrong')
  expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.')
  expect(expiredNotice()).not.toBeInTheDocument()
  await signIn('coach')
  expect(await screen.findByRole('heading', { level: 1, name: 'Maps' })).toBeInTheDocument()
})

// --- Logging out

test('Logout asks first, and Cancel changes nothing', async () => {
  await openApp()
  await userEvent.click(screen.getByRole('button', { name: 'Logout' }))
  const dialog = screen.getByRole('dialog', { name: 'Do you want to log out?' })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Noa Bar')).toBeInTheDocument()
  expect(localStorage.getItem(TOKEN_KEY)).not.toBeNull()
})

test('Logout goes to the login page without "Session expired", and the next user starts on the Dashboard', async () => {
  await openApp({ as: 'admin', path: '/admin/users' })
  await logOut()
  expect(loginPage()).toBeInTheDocument()
  expect(expiredNotice()).not.toBeInTheDocument()
  expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
  await signIn('coach')
  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
})

test('the next user sees nothing of the first one, who finds their own choices again', async () => {
  const api = await openApp()
  await screen.findByText('5 riders')
  await userEvent.selectOptions(season(), '2024')
  await screen.findByText('2 riders')
  await userEvent.click(screen.getByRole('button', { name: 'Configure' }))
  await userEvent.click(screen.getByRole('button', { name: 'Climb Trend' }))
  expect(charts()).toBe(2)
  await logOut()
  const before = api.requests().length

  await signIn('admin')
  await screen.findByText('5 riders')
  expect(screen.queryByText('Noa Bar')).not.toBeInTheDocument()
  expect(season()).toHaveValue('2026')
  expect(charts()).toBe(3)
  const tokens = api.requests().slice(before + 1).map((request) => request.token)
  expect(new Set(tokens)).toEqual(new Set([tokenOf(ACCOUNTS.admin)]))

  await logOut()
  await signIn('coach')
  await screen.findByText('5 riders')
  expect(charts()).toBe(2)
})

test.each(['the riders', 'a refusal'])("the first user's late answer, %s, changes nothing for the next user", async (answer) => {
  const api = await openApp()
  await screen.findByText('5 riders')
  api.hold()
  await userEvent.selectOptions(season(), '2024')
  await logOut()
  await signIn('admin')
  await waitFor(() => expect(season()).toHaveValue('2026'))
  if (answer === 'a refusal') api.expire('coach')
  await act(async () => api.release('main 2024'))
  await act(async () => api.release('main 2026'))
  expect(await screen.findByText('5 riders')).toBeInTheDocument()
  expect(screen.getByText('Dana Levi')).toBeInTheDocument()
})

test('each user finds their own pins, also after signing in again', async () => {
  const api = await openApp({ api: fakeApi({ adminPins: [3] }) })
  const pinned = () =>
    screen.getAllByRole('button', { name: /^Pin /, pressed: true }).map((button) => button.getAttribute('aria-label'))
  await userEvent.click(await screen.findByRole('button', { name: 'Pin Eli' }))
  expect(pinned()).toEqual(['Pin Eli'])
  await logOut()
  await signIn('admin')
  await screen.findByRole('button', { name: 'Pin Cleo' })
  expect(pinned()).toEqual(['Pin Cleo'])
  await logOut()
  await signIn('coach')
  await screen.findByRole('button', { name: 'Pin Eli' })
  expect(pinned()).toEqual(['Pin Eli'])
  expect([api.storedPins('coach'), api.storedPins('admin')]).toEqual([[5], [3]])
})

// --- Other tabs

test('a logout in another tab signs out this one, and its old token is not sent again', async () => {
  const api = await openApp()
  changeInOtherTab(null)
  expect(loginPage()).toBeInTheDocument()
  expect(expiredNotice()).not.toBeInTheDocument()
  await signIn('coach', 'wrong')
  expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.')
  expect(api.requests().at(-1)).toEqual({ path: '/api/auth/login', token: null })
})

test('when another user signs in in another tab, this one becomes theirs', async () => {
  const api = await openApp()
  await screen.findByText('5 riders')
  await userEvent.selectOptions(season(), '2024')
  await screen.findByText('2 riders')
  changeInOtherTab(tokenOf(ACCOUNTS.admin))
  expect(await screen.findByText('Dana Levi')).toBeInTheDocument()
  await screen.findByText('5 riders')
  expect(api.requests().at(-1)?.token).toBe(tokenOf(ACCOUNTS.admin))
})

test('"Session expired" stays when another tab drops the same token', async () => {
  const api = await openApp()
  await screen.findByText('5 riders')
  api.expire('coach')
  await userEvent.selectOptions(season(), '2024')
  await waitFor(() => expect(expiredNotice()).toBeInTheDocument())
  changeInOtherTab(null)
  expect(expiredNotice()).toBeInTheDocument()
})

// --- Saved items

test('a saved list that can not be loaded says so and does not hide the others', async () => {
  function Shown() {
    return <output>{JSON.stringify(useSavedItems())}</output>
  }
  const api = fakeApi({ coachPins: [4] })
  api.fail('/api/views', 'The database is not available.')
  setToken(tokenOf(ACCOUNTS.coach))
  render(
    <SavedItemsProvider>
      <Shown />
    </SavedItemsProvider>,
  )
  await waitFor(() =>
    expect(JSON.parse(screen.getByRole('status').textContent)).toEqual({
      pins: { items: [4], error: null, saveErrors: [] },
      views: { items: null, error: 'The database is not available.' },
      graphs: { items: [], error: null },
    }),
  )
})
