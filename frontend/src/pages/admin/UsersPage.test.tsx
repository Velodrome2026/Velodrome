import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import type { ManagedUser } from '../../api'
import { ACCOUNTS, fakeApi, managed } from '../../test/fakeApi'
import { openApp } from '../../test/openApp'

const { admin, coach, guest } = ACCOUNTS
const WAITING: ManagedUser = {
  user_id: 9,
  name: 'Tal Oz',
  email: 'tal@velodrome.test',
  role: 'guest',
  status: 'pending',
  created_on: '2026-12-26T09:05:00',
}

async function openUsers(users: ManagedUser[] = [managed(admin), managed(coach), managed(guest), WAITING]) {
  const api = await openApp({ path: '/admin/users', as: 'admin', api: fakeApi({ users }) })
  await screen.findByRole('table', { name: 'Accounts' })
  return api
}

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => userEvent.click(button(name))
const dialog = () => within(screen.getByRole('dialog'))
const choose = (name: string) => userEvent.click(dialog().getByRole('button', { name }))
/** The text of each cell, without the buttons. */
const rows = (table: string) =>
  within(screen.getByRole('table', { name: table }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.children].slice(0, -1).map((cell) => cell.textContent))

test('requests are apart from the accounts, with who, when, role and status', async () => {
  await openUsers([managed(admin), managed(coach, { status: 'inactive' }), managed(guest, { name: null }), WAITING])
  expect(screen.getByRole('heading', { name: 'Waiting requests (1)' })).toBeInTheDocument()
  expect(rows('Waiting requests')).toEqual([['Tal Oz', 'tal@velodrome.test', '26/12/2026']])
  expect(screen.getByRole('heading', { name: 'Accounts (3)' })).toBeInTheDocument()
  expect(rows('Accounts')).toEqual([
    ['Dana Levi', 'dana@velodrome.test', 'admin', 'active'],
    ['Noa Bar', 'noa@velodrome.test', 'coach', 'inactive'],
    ['–No data', 'gil@velodrome.test', 'guest', 'active'],
  ])
})

test('without requests it says so', async () => {
  await openUsers([managed(admin)])
  expect(screen.getByText('Nobody is waiting for approval.')).toBeInTheDocument()
})

test('approving needs a role, and moves the person to the accounts', async () => {
  const api = await openUsers()
  await click('Approve: Tal Oz')
  const role = dialog().getByRole('combobox', { name: 'Role' })
  expect(role).toBeRequired()
  expect(role).toHaveValue('')
  await userEvent.selectOptions(role, 'coach')
  await choose('Approve')
  await screen.findByRole('heading', { name: 'Accounts (4)' })
  expect(api.userChanges).toEqual([{ method: 'POST', path: '/api/admin/users/9/approve', body: { role: 'coach' } }])
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(rows('Accounts').at(-1)).toEqual(['Tal Oz', 'tal@velodrome.test', 'coach', 'active'])
})

test.each([
  ['Reject: Tal Oz', 'Reject', '/api/admin/users/9/reject'],
  ['Deactivate: Noa Bar', 'Deactivate', '/api/admin/users/2/deactivate'],
])('%s asks first, and Cancel changes nothing', async (name, confirm, path) => {
  const api = await openUsers()
  await click(name)
  await choose('Cancel')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(api.userChanges).toEqual([])
  await click(name)
  await choose(confirm)
  await waitFor(() => expect(screen.queryByRole('button', { name })).not.toBeInTheDocument())
  expect(api.userChanges).toEqual([{ method: 'POST', path, body: undefined }])
})

test('activating an account needs no question', async () => {
  await openUsers([managed(admin), managed(coach, { status: 'inactive' })])
  await click('Activate: Noa Bar')
  expect(await screen.findByRole('button', { name: 'Deactivate: Noa Bar' })).toBeInTheDocument()
})

test('an edit sends only what is different', async () => {
  const api = await openUsers([managed(admin), managed(coach, { name: null })])
  await click('Edit: noa@velodrome.test')
  await userEvent.selectOptions(dialog().getByRole('combobox', { name: 'Role' }), 'admin')
  await choose('Save')
  await waitFor(() => expect(rows('Accounts')[1][2]).toBe('admin'))
  await click('Edit: noa@velodrome.test')
  await userEvent.type(dialog().getByRole('textbox', { name: 'Name' }), ' Noa Bar ')
  const email = dialog().getByRole('textbox', { name: 'Email, used to sign in' })
  await userEvent.clear(email)
  await userEvent.type(email, 'noa.b@velodrome.test')
  await choose('Save')
  await waitFor(() => expect(rows('Accounts')[1].slice(0, 2)).toEqual(['Noa Bar', 'noa.b@velodrome.test']))
  expect(api.userChanges.map(({ body }) => body)).toEqual([
    { role: 'admin' },
    { name: 'Noa Bar', email: 'noa.b@velodrome.test' },
  ])
})

test('saving an edit without a change sends nothing', async () => {
  const api = await openUsers()
  await click('Edit: Noa Bar')
  await choose('Save')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(api.userChanges).toEqual([])
})

test('a refused edit says why and keeps what was typed', async () => {
  const api = await openUsers()
  await click('Edit: Noa Bar')
  const name = dialog().getByRole('textbox', { name: 'Name' })
  await userEvent.type(name, '-Lev')
  api.fail('/api/admin/users/2', 'Another account or request already uses this email.')
  await choose('Save')
  expect(await dialog().findByRole('alert')).toHaveTextContent('Another account or request already uses this email.')
  expect(name).toHaveValue('Noa Bar-Lev')
  await choose('Save')
  await waitFor(() => expect(rows('Accounts')[1][0]).toBe('Noa Bar-Lev'))
})

test('a refused deactivation is explained above the lists', async () => {
  const api = await openUsers()
  await click('Deactivate: Dana Levi')
  api.fail('/api/admin/users/1/deactivate', 'This is the last active admin.')
  await choose('Deactivate')
  expect(await screen.findByRole('alert')).toHaveTextContent('Dana Levi was not changed. This is the last active admin.')
  expect(button('Deactivate: Dana Levi')).toBeInTheDocument()
})

test('an admin who takes away their own role loses the page', async () => {
  await openUsers()
  await click('Edit: Dana Levi')
  await userEvent.selectOptions(dialog().getByRole('combobox', { name: 'Role' }), 'coach')
  await choose('Save')
  expect(await screen.findByText('Only admins can open this page.')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument()
})

test('an admin who deactivates their own account is signed out', async () => {
  await openUsers()
  await click('Deactivate: Dana Levi')
  expect(screen.getByRole('dialog', { name: 'Deactivate your own account?' })).toBeInTheDocument()
  await choose('Deactivate')
  expect(await screen.findByRole('heading', { name: 'Sign in to Velodrome' })).toBeInTheDocument()
})

test('a list that fails to load can be tried again', async () => {
  const api = fakeApi()
  api.fail('/api/admin/users', 'Database unavailable')
  await openApp({ path: '/admin/users', as: 'admin', api })
  expect(await screen.findByText('Database unavailable')).toBeInTheDocument()
  await click('Try again')
  expect(await screen.findByRole('table', { name: 'Accounts' })).toBeInTheDocument()
})

test('a second change is also sent while the first one is still being saved', async () => {
  const api = await openUsers()
  let finish = () => {}
  await click('Deactivate: Noa Bar')
  api.fetch.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => (finish = resolve))
    return new Response(null, { status: 204 })
  })
  await choose('Deactivate')
  await click('Deactivate: Gil Tal')
  await choose('Deactivate')
  expect(await screen.findByRole('button', { name: 'Activate: Gil Tal' })).toBeInTheDocument()
  finish()
})

test('the focus is not lost when the request was already decided by another admin', async () => {
  const api = await openUsers()
  await click('Approve: Tal Oz')
  await userEvent.selectOptions(dialog().getByRole('combobox', { name: 'Role' }), 'coach')
  api.fail('/api/admin/users/9/approve', "This account doesn't exist any more.")
  api.removeUser(9)
  await choose('Approve')
  await screen.findByText('Nobody is waiting for approval.')
  await choose('Cancel')
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus())
})

const many = (count: number) => [
  managed(admin),
  ...Array.from({ length: count - 1 }, (_, i) => managed({ ...guest, user_id: 100 + i, name: `User ${i + 2}` })),
]

test('accounts come 20 to a page, and the pages stop at both ends', async () => {
  await openUsers([...many(41), WAITING])
  const names = () => rows('Accounts').map(([name]) => name)
  expect(names()).toHaveLength(20)
  expect(button('Previous')).toHaveAttribute('aria-disabled', 'true')
  await click('Next')
  expect(names()[0]).toBe('User 21')
  await click('Next')
  expect(names()).toEqual(['User 41'])
  expect(screen.getByText('Page 3 of 3')).toBeInTheDocument()
  await click('Next')
  expect(names()).toEqual(['User 41'])
  await click('Previous')
  expect(names()[0]).toBe('User 21')
  expect(rows('Waiting requests')).toHaveLength(1)
})

test('20 accounts need no pages, and a change keeps the page', async () => {
  await openUsers(many(20))
  expect(screen.queryByRole('navigation', { name: 'Pages of accounts' })).not.toBeInTheDocument()
  cleanup()
  await openUsers(many(21))
  await click('Next')
  await click('Deactivate: User 21')
  await choose('Deactivate')
  expect(await screen.findByRole('button', { name: 'Activate: User 21' })).toBeInTheDocument()
  expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
})

const searchField = () => screen.getByRole('searchbox', { name: 'Search by name or email' })
const roleFilter = () => screen.getByRole('combobox', { name: 'Role' })

test('the search looks in names and emails, and works together with the role', async () => {
  await openUsers([managed(admin), managed(coach), managed(guest, { name: null }), WAITING])
  await userEvent.type(searchField(), ' NOA ')
  expect(rows('Accounts').map(([name]) => name)).toEqual(['Noa Bar'])
  expect(screen.getByRole('heading', { name: 'Accounts (1 of 3)' })).toBeInTheDocument()
  await userEvent.clear(searchField())
  await userEvent.type(searchField(), 'gil@')
  expect(rows('Accounts')).toHaveLength(1)
  await userEvent.clear(searchField())
  await userEvent.selectOptions(roleFilter(), 'admin')
  expect(rows('Accounts').map(([name]) => name)).toEqual(['Dana Levi'])
  expect(rows('Waiting requests')).toHaveLength(1)
  await userEvent.type(searchField(), 'noa')
  expect(screen.queryByRole('table', { name: 'Accounts' })).not.toBeInTheDocument()
  await click('Reset filter')
  expect(rows('Accounts')).toHaveLength(3)
  expect(roleFilter()).toHaveValue('all')
  expect(searchField()).toHaveFocus()
})

test('a search on a later page shows its results from the first page', async () => {
  await openUsers(many(45))
  await click('Next')
  await click('Next')
  await userEvent.type(searchField(), 'user')
  expect(screen.getByRole('heading', { name: 'Accounts (44 of 45)' })).toBeInTheDocument()
  expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
  expect(rows('Accounts')[0][0]).toBe('User 2')
})

test('spaces in an old name or email are not a change', async () => {
  const api = await openUsers([managed(admin), managed(coach, { name: ' ', email: ' noa@velodrome.test ' })])
  await userEvent.click(screen.getAllByRole('button', { name: /^Edit/ })[1])
  await userEvent.selectOptions(dialog().getByRole('combobox', { name: 'Role' }), 'guest')
  await choose('Save')
  await waitFor(() => expect(api.userChanges.map(({ body }) => body)).toEqual([{ role: 'guest' }]))
})
