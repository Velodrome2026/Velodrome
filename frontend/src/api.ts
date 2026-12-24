import type { components } from './api-types'

export type TeamKey = components['schemas']['Team']['team']
export type Team = components['schemas']['Team']
export type Rider = components['schemas']['Rider']
export type SeriesRequest = components['schemas']['SeriesRequest']
export type SummaryRequest = components['schemas']['SummaryRequest']
export type SummaryResult = components['schemas']['SummaryResult']
export type Granularity = components['schemas']['SummaryRequest']['granularity']

/** Both days are included, as YYYY-MM-DD. */
export type DateRange = { start: string; end: string }

/** With a `body` it is a POST. The error's message can be shown to the user. */
async function getJson<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
  const post = body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  let response: Response
  try {
    response = await fetch(path, { ...post, signal })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('The server could not be reached.', { cause: error })
  }
  if (!response.ok) {
    // `detail` is a sentence, except on a 422 (docs/api-contract.md). The Vite proxy answers without a body.
    const problem = await response.json().catch(() => null)
    throw new Error(
      typeof problem?.detail === 'string' ? problem.detail : `The server returned an error (HTTP ${response.status}).`,
    )
  }
  return response.json()
}

export const getTeams = (signal: AbortSignal) => getJson<Team[]>('/api/teams', signal)

export function getRiders(team: TeamKey, season: number, dates: DateRange, signal: AbortSignal) {
  const query = new URLSearchParams({ team, season: String(season), start_date: dates.start, end_date: dates.end })
  return getJson<Rider[]>(`/api/riders?${query}`, signal)
}

export const getSummary = (request: SummaryRequest, signal: AbortSignal) =>
  getJson<SummaryResult>('/api/summary', signal, request)
