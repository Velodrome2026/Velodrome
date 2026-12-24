import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import App from '../App'
import type { User } from '../api'
import { SessionProvider } from '../session/SessionProvider'
import { ACCOUNTS, fakeApi, tokenOf } from './fakeApi'

type Options = {
  path?: string
  /** Who is already signed in, like after a reload. null: nobody. */
  as?: User['role'] | null
  api?: ReturnType<typeof fakeApi>
}

/** Opens the whole app at an address, and waits for the header when somebody is signed in. */
export async function openApp({ path = '/', as = 'coach', api = fakeApi() }: Options = {}) {
  if (as) localStorage.setItem('velodrome.token', JSON.stringify(tokenOf(ACCOUNTS[as])))
  render(
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </MemoryRouter>,
  )
  if (as) await screen.findByRole('banner')
  return api
}
