import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import App from './App'
import { SessionContext, type User } from './session/session'
import { fakeApi } from './test/fakeApi'

const ADMIN: User = { name: 'Dana Levi', role: 'admin' }

beforeEach(() => void fakeApi())

function open(path = '/', user: User | null = ADMIN) {
  const logout = vi.fn()
  render(
    <MemoryRouter initialEntries={[path]}>
      <SessionContext value={{ user, logout }}>
        <App />
      </SessionContext>
    </MemoryRouter>,
  )
  return { logout }
}

const menu = () => within(screen.getByRole('navigation', { name: 'Main' }))
const ridersPanel = () => screen.queryByRole('complementary', { name: 'Cyclists' })

test('the header shows the logos, the user and their role', () => {
  open()
  expect(screen.getByAltText('NSN Cycling Team')).toBeInTheDocument()
  expect(screen.getByAltText('CDA Lab')).toBeInTheDocument()
  expect(screen.getByAltText('Ben-Gurion University')).toBeInTheDocument()
  expect(screen.getByText('Dana Levi')).toBeInTheDocument()
  expect(screen.getByText('admin')).toBeInTheDocument()
  expect(screen.getByText('DL')).toBeInTheDocument()
})

test('Logout ends the session', async () => {
  const { logout } = open()
  await userEvent.click(screen.getByRole('button', { name: 'Logout' }))
  expect(logout).toHaveBeenCalledOnce()
})

test('every page is reachable from the menu, and only the open one is marked', async () => {
  open('/help')
  for (const label of ['Dashboard', 'Maps', 'Help', 'Users']) {
    await userEvent.click(menu().getByRole('link', { name: label }))
    expect(screen.getByRole('heading', { level: 1, name: label })).toBeInTheDocument()
    expect(document.title).toBe(`${label} - Velodrome`)
    const marked = menu()
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page')
    expect(marked.map((link) => link.textContent)).toEqual([label])
  }
})

test.each([
  ['a coach', { name: 'Noa', role: 'coach' } as const],
  ['a guest', { name: 'Gil', role: 'guest' } as const],
  ['nobody signed in', null],
])('%s gets no Users link and no Users page', (_, user) => {
  open('/admin/users', user)
  expect(menu().queryByRole('link', { name: 'Users' })).not.toBeInTheDocument()
  expect(screen.getByText('Only admins can open this page.')).toBeInTheDocument()
})

test('an unknown address says so and links to the Dashboard', async () => {
  open('/nowhere')
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  await userEvent.click(within(screen.getByRole('main')).getByRole('link', { name: 'Dashboard' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
})

test('Dashboard and Maps share one riders panel, and Help has none', async () => {
  open('/')
  const panel = ridersPanel()
  expect(panel).toBeInTheDocument()
  await userEvent.click(menu().getByRole('link', { name: 'Maps' }))
  expect(ridersPanel()).toBe(panel)
  await userEvent.click(menu().getByRole('link', { name: 'Help' }))
  expect(ridersPanel()).not.toBeInTheDocument()
})

test('Configure opens and closes the configuration panel', async () => {
  open()
  const button = screen.getByRole('button', { name: 'Configure' })
  expect(button).toHaveAttribute('aria-expanded', 'false')
  await userEvent.click(button)
  expect(screen.getByRole('region', { name: 'Configuration' })).toBeInTheDocument()
  expect(button).toHaveAttribute('aria-expanded', 'true')
  await userEvent.click(button)
  expect(screen.queryByRole('region', { name: 'Configuration' })).not.toBeInTheDocument()
})
