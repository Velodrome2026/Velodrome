import { vi } from 'vitest'
import type { Rider, Team } from '../api'

export const TEAMS: Team[] = [
  {
    team: 'main',
    seasons: [
      { season: 2026, name: 'NSN Cycling Team' },
      { season: 2024, name: 'Israel - Premier Tech' },
      { season: 2023, name: 'Israel - Premier Tech' },
    ],
  },
  { team: 'development', seasons: [{ season: 2026, name: 'NSN Development Team' }] },
]

export const rider = (rider_id: number, name: string, has_rides = true): Rider => ({
  rider_id,
  name,
  short_name: name,
  has_rides,
})

const ROSTERS: Record<string, Rider[]> = {
  'main 2026': [rider(1, 'Ada'), rider(2, 'Ben', false), rider(3, 'Cleo'), rider(4, 'Dan'), rider(5, 'Eli')],
  'main 2024': [rider(4, 'Dan'), rider(6, 'Finn')],
  'main 2023': [rider(7, 'Gus')],
  'development 2026': [rider(8, 'Hal'), rider(9, 'Ido')],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/**
 * Answers /api/teams, /api/riders and /api/pins. After hold(), roster requests wait until release("main 2024").
 * fail(message) makes the next request for teams or riders an error, failPins(message) the next one for pins.
 * `pins` is what the server has stored.
 */
export function fakeApi(pins: number[] = []) {
  const waiting = new Map<string, () => void>()
  let holding = false
  let failure: string | null = null
  let pinsFailure: string | null = null
  const fetch = vi.fn(async (path: string, options?: RequestInit) => {
    if (path.startsWith('/api/pins')) {
      if (pinsFailure) {
        const detail = pinsFailure
        pinsFailure = null
        return json({ detail }, 503)
      }
      if (path === '/api/pins') return json(pins)
      const riderId = Number(path.split('/').at(-1))
      pins = pins.filter((id) => id !== riderId)
      if (options?.method === 'PUT') pins.push(riderId)
      return new Response(null, { status: 204 })
    }
    if (failure) {
      const detail = failure
      failure = null
      return json({ detail }, 503)
    }
    const url = new URL(path, 'http://test')
    if (url.pathname === '/api/teams') return json(TEAMS)
    const roster = `${url.searchParams.get('team')} ${url.searchParams.get('season')}`
    // Ignores the abort signal on purpose: a cancelled answer can still arrive.
    if (holding) await new Promise<void>((resolve) => waiting.set(roster, resolve))
    return json(ROSTERS[roster])
  })
  vi.stubGlobal('fetch', fetch)
  return {
    fetch,
    hold: () => {
      holding = true
    },
    release: (roster: string) => waiting.get(roster)!(),
    fail: (message: string) => {
      failure = message
    },
    failPins: (message: string) => {
      pinsFailure = message
    },
    storedPins: () => pins,
  }
}
