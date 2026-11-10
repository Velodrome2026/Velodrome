// Calls to the Velodrome API. In development Vite passes /api/... on to localhost:8000.
// Types mirror the backend's response models (src/velodrome/api/*.py).

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal })
  if (!response.ok) {
    // The API answers errors with {"detail": ...}; the Vite proxy answers 5xx with an empty body
    // when the API itself isn't running.
    const body = await response.json().catch(() => null)
    const detail = typeof body?.detail === 'string' ? body.detail : null
    throw new ApiError(response.status, detail ?? `The API isn't answering (HTTP ${response.status}).`)
  }
  return response.json()
}

// --- Health ---------------------------------------------------------------------------

export type Health = {
  status: string
  database: string
  latest_ride: string | null
}

export const getHealth = (signal?: AbortSignal) => getJson<Health>('/api/health', signal)

// --- Riders ---------------------------------------------------------------------------

export type TeamRole = 'main' | 'development'

export type Season = {
  season: number
  riders: number
  development_riders: number
  main_team_name: string | null
}

export type TeamSpell = {
  role: TeamRole
  team_name: string
  start_date: string | null
  stop_date: string | null
}

export type Coverage = {
  /** Share of rides (0–1) with best-power values; null without rides. */
  power_curve: number | null
  heart_rate: number | null
  wellness_days: number
}

export type Rider = {
  id: number
  name: string
  nation: string | null
  age: number | null
  status: string
  role: TeamRole
  team_name: string
  teams: TeamSpell[]
  rides: number
  hours: number | null
  tss: number | null
  last_ride: string | null
  coverage: Coverage
}

export type SeasonSummary = {
  riders: number
  riders_with_rides: number
  rides: number
  hours: number
  power_curve: number | null
  last_ride: string | null
}

export type RidersResponse = {
  season: number
  summary: SeasonSummary
  riders: Rider[]
}

export const getSeasons = (signal?: AbortSignal) => getJson<Season[]>('/api/seasons', signal)

export const getRiders = (season: number, signal?: AbortSignal) =>
  getJson<RidersResponse>(`/api/riders?season=${encodeURIComponent(season)}`, signal)
