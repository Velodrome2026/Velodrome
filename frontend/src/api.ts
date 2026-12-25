import type { components, paths } from './api-types'

type Schemas = components['schemas']
export type TeamKey = Schemas['Team']['team']
export type Team = Schemas['Team']
export type Rider = Schemas['Rider']
export type Benchmark = Schemas['Benchmark']
export type PowerFilterResult = Schemas['PowerFilterResult']
/** What the power filter looks for. The team and season are the panel's. */
export type PowerChoice = Omit<paths['/api/power-filter']['get']['parameters']['query'], 'team' | 'season'>
export type SeriesRequest = Schemas['SeriesRequest']
export type SummaryRequest = Schemas['SummaryRequest']
export type SummaryResult = Schemas['SummaryResult']
export type Granularity = Schemas['SummaryRequest']['granularity']
export type User = Schemas['User']
export type View = Schemas['View']
export type Graph = Schemas['Graph']

/** Both days are included, as YYYY-MM-DD. */
export type DateRange = { start: string; end: string }

// --- The login token, set only by SessionProvider

let token: string | null = null
let onRefused: ((expired: boolean) => void) | undefined

export const currentToken = () => token

/** Every request from now on carries the token. `whenRefused` runs when the server refuses it: expired, or not valid. */
export function setToken(next: string | null, whenRefused?: (expired: boolean) => void) {
  token = next
  onRefused = whenRefused
}

// --- Requests

/** The error's message can be shown to the user. */
async function send(path: string, init: RequestInit): Promise<Response> {
  const sent = token
  const headers = new Headers(init.headers)
  if (sent !== null) headers.set('Authorization', `Bearer ${sent}`)
  let response: Response
  try {
    response = await fetch(path, { ...init, headers })
  } catch (error) {
    if (init.signal?.aborted) throw error
    throw new Error('The server could not be reached.', { cause: error })
  }
  if (!response.ok) {
    // `detail` is a sentence, except on a 422 (docs/api-contract.md). The Vite proxy answers without a body.
    const body = await response.json().catch((error) => {
      if (init.signal?.aborted) throw error
      return null
    })
    // A late answer to an earlier user's token says nothing about the current one.
    if (response.status === 401 && sent !== null && sent === token) onRefused?.(body?.detail === 'Session expired.')
    throw new Error(
      typeof body?.detail === 'string' ? body.detail : `The server returned an error (HTTP ${response.status}).`,
    )
  }
  return response
}

async function requestJson<T>(path: string, init: RequestInit): Promise<T> {
  return (await send(path, init)).json()
}

const getJson = <T>(path: string, signal: AbortSignal) => requestJson<T>(path, { signal })

const postJson = <T>(path: string, body: object, signal?: AbortSignal) =>
  requestJson<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })

export const postLogin = (email: string, password: string) =>
  postJson<Schemas['LoginResult']>('/api/auth/login', { email, password })

export const getMe = (signal: AbortSignal) => getJson<User>('/api/auth/me', signal)

export const getPins = (signal: AbortSignal) => getJson<number[]>('/api/pins', signal)
export const getViews = (signal: AbortSignal) => getJson<View[]>('/api/views', signal)
export const getGraphs = (signal: AbortSignal) => getJson<Graph[]>('/api/graphs', signal)

export const getTeams = (signal: AbortSignal) => getJson<Team[]>('/api/teams', signal)

export function getRiders(team: TeamKey, season: number, dates: DateRange, signal: AbortSignal) {
  const query = new URLSearchParams({ team, season: String(season), start_date: dates.start, end_date: dates.end })
  return getJson<Rider[]>(`/api/riders?${query}`, signal)
}

export const getBenchmarks = (signal: AbortSignal) => getJson<Benchmark[]>('/api/power-benchmarks', signal)

export function getPowerFilter(team: TeamKey, season: number, choice: PowerChoice, signal: AbortSignal) {
  const query = new URLSearchParams({ team, season: String(season), ...choice })
  return getJson<PowerFilterResult>(`/api/power-filter?${query}`, signal)
}

export const getSummary = (request: SummaryRequest, signal: AbortSignal) =>
  postJson<SummaryResult>('/api/summary', request, signal)

/** Pins or unpins one rider. Doing it twice changes nothing. */
export async function savePin(riderId: number, isPinned: boolean): Promise<void> {
  await send(`/api/pins/${riderId}`, { method: isPinned ? 'PUT' : 'DELETE' })
}
