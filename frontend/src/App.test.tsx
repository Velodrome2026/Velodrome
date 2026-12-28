import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { openApp } from './test/openApp'

const menu = () => within(screen.getByRole('navigation', { name: 'Main' }))
const ridersPanel = () => screen.queryByRole('complementary', { name: 'Cyclists' })

test('the header shows the logos, the user and their role', async () => {
  await openApp({ as: 'admin' })
  expect(screen.getByAltText('NSN Cycling Team')).toBeInTheDocument()
  expect(screen.getByAltText('CDA Lab')).toBeInTheDocument()
  expect(screen.getByAltText('Ben-Gurion University')).toBeInTheDocument()
  expect(screen.getByText('Dana Levi')).toBeInTheDocument()
  expect(screen.getByText('admin')).toBeInTheDocument()
  expect(screen.getByText('DL')).toBeInTheDocument()
})

test('every page is reachable from the menu, and only the open one is marked', async () => {
  await openApp({ path: '/help', as: 'admin' })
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

test.each(['coach', 'guest'] as const)('a %s gets no Users link and no Users page', async (role) => {
  await openApp({ path: '/admin/users', as: role })
  expect(menu().queryByRole('link', { name: 'Users' })).not.toBeInTheDocument()
  expect(screen.getByText('Only admins can open this page.')).toBeInTheDocument()
})

test.each(['coach', 'guest'] as const)('no account is asked for when a %s opens the Users page', async (role) => {
  const api = await openApp({ path: '/admin/users', as: role })
  expect(api.requests().filter(({ path }) => path.startsWith('/api/admin'))).toEqual([])
})

test('/admin opens its first page', async () => {
  await openApp({ path: '/admin', as: 'admin' })
  expect(await screen.findByRole('heading', { level: 1, name: 'Users' })).toBeInTheDocument()
})

test('a guest is told they have no access, and no data is asked for', async () => {
  const api = await openApp({ as: 'guest' })
  for (const page of ['Maps', 'Dashboard']) {
    await userEvent.click(menu().getByRole('link', { name: page }))
    expect(screen.getByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument()
    expect(ridersPanel()).not.toBeInTheDocument()
  }
  await userEvent.click(menu().getByRole('link', { name: 'Help' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Help' })).toBeInTheDocument()
  expect(api.requests().map((request) => request.path)).toEqual(['/api/auth/me'])
})

test('an unknown address says so and links to the Dashboard', async () => {
  await openApp({ path: '/nowhere' })
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  await userEvent.click(within(screen.getByRole('main')).getByRole('link', { name: 'Dashboard' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
})

test('Dashboard and Maps share one riders panel, and Help has none', async () => {
  await openApp()
  const panel = ridersPanel()
  expect(panel).toBeInTheDocument()
  await userEvent.click(menu().getByRole('link', { name: 'Maps' }))
  expect(ridersPanel()).toBe(panel)
  await userEvent.click(menu().getByRole('link', { name: 'Help' }))
  expect(ridersPanel()).not.toBeInTheDocument()
})

test('Configure opens and closes the configuration panel', async () => {
  await openApp()
  const button = screen.getByRole('button', { name: 'Configure' })
  expect(button).toHaveAttribute('aria-expanded', 'false')
  await userEvent.click(button)
  expect(screen.getByRole('region', { name: 'Configuration' })).toBeInTheDocument()
  expect(button).toHaveAttribute('aria-expanded', 'true')
  await userEvent.click(button)
  expect(screen.queryByRole('region', { name: 'Configuration' })).not.toBeInTheDocument()
})
