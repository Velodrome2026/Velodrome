import type { components } from './api-types'

export type TeamKey = components['schemas']['Team']['team']
export type Team = components['schemas']['Team']
export type Rider = components['schemas']['Rider']
export type SummaryResult = components['schemas']['SummaryResult']
export type Granularity = components['schemas']['SummaryRequest']['granularity']

/** Both days are included, as YYYY-MM-DD. */
export type DateRange = { start: string; end: string }

/** The error's message can be shown to the user. */
async function send(path: string, options: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(path, options)
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new Error('The server could not be reached.', { cause: error })
  }
  if (!response.ok) {
    // `detail` is a sentence, except on a 422 (docs/api-contract.md). The Vite proxy answers without a body.
    const body = await response.json().catch(() => null)
    throw new Error(
      typeof body?.detail === 'string' ? body.detail : `The server returned an error (HTTP ${response.status}).`,
    )
  }
  return response
}

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  return (await send(path, { signal })).json()
}

export const getTeams = (signal: AbortSignal) => getJson<Team[]>('/api/teams', signal)

export function getRiders(team: TeamKey, season: number, dates: DateRange, signal: AbortSignal) {
  const query = new URLSearchParams({ team, season: String(season), start_date: dates.start, end_date: dates.end })
  return getJson<Rider[]>(`/api/riders?${query}`, signal)
}

/** The signed-in user's pinned riders, by id. */
export const getPins = (signal: AbortSignal) => getJson<number[]>('/api/pins', signal)

/** Pins or unpins one rider. Doing it twice changes nothing. */
export async function savePin(riderId: number, isPinned: boolean): Promise<void> {
  await send(`/api/pins/${riderId}`, { method: isPinned ? 'PUT' : 'DELETE' })
}
