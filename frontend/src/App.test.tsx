import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import App from './App'
import type { Health } from './api'

const answer = (respond: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(respond))

test('says it is checking until the API answers', () => {
  answer(() => new Promise(() => {}))
  render(<App />)
  expect(screen.getByRole('status')).toHaveTextContent('Checking connection…')
})

test('names the database when the API is healthy', async () => {
  const health: Health = { status: 'ok', database: 'NewVelodromeDatabase' }
  answer(async () => Response.json(health))
  render(<App />)
  expect(await screen.findByText('Connected to NewVelodromeDatabase')).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledWith('/api/health')
})

test("shows the API's reason when the database is down", async () => {
  answer(async () => Response.json({ detail: 'Database unavailable' }, { status: 503 }))
  render(<App />)
  expect(await screen.findByText('Not connected: Database unavailable')).toBeInTheDocument()
})

test('says the API is not answering when the reply has no reason', async () => {
  answer(async () => new Response(null, { status: 502 }))
  render(<App />)
  expect(await screen.findByText("Not connected: The API isn't answering (HTTP 502)")).toBeInTheDocument()
})
