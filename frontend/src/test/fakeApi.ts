import { vi } from 'vitest'
import type { Rider, SummaryRequest, SummaryResult, Team } from '../api'
import { result } from './chartData'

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

/** One period, the first day, with a value per rider: rider 3 has 300. */
export const values = ({ start_date, rider_ids, series }: SummaryRequest): SummaryResult => ({
  periods: [start_date],
  results: rider_ids.flatMap((id) => series.map((_, i) => result(id, i, [id * 100]))),
})

/** As `values`, but nobody has any, so no chart is drawn. */
const noValues = (request: SummaryRequest): SummaryResult => ({
  periods: [request.start_date],
  results: request.rider_ids.flatMap((id) => request.series.map((_, i) => result(id, i, [null]))),
})

/**
 * Answers /api/teams, /api/riders and /api/summary. After hold(), roster requests wait until release("main 2024").
 * fail(message) makes the next team or roster request an error. `summary` answers the charts; it may wait or throw.
 */
export function fakeApi(summary: (request: SummaryRequest) => SummaryResult | Promise<SummaryResult> = noValues) {
  const waiting = new Map<string, () => void>()
  let holding = false
  let failure: string | null = null
  const summaries: SummaryRequest[] = []
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/summary') {
      const request = JSON.parse(init!.body as string) as SummaryRequest
      summaries.push(request)
      try {
        return json(await summary(request))
      } catch (error) {
        return json({ detail: (error as Error).message }, 503)
      }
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
    /** The addresses asked for so far, without the charts' requests. */
    paths: () => fetch.mock.calls.map(([path]) => path).filter((path) => path !== '/api/summary'),
    /** The charts' requests so far. */
    summaries,
    hold: () => {
      holding = true
    },
    release: (roster: string) => waiting.get(roster)!(),
    fail: (message: string) => {
      failure = message
    },
  }
}
