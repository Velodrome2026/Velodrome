import type { components, paths } from './api-types'

type Schemas = components['schemas']
export type TeamKey = Schemas['Team']['team']
export type Team = Schemas['Team']
export type Rider = Schemas['Rider']
export type Benchmark = Schemas['Benchmark']
export type PowerFilterResult = Schemas['PowerFilterResult']
/** What the power filter looks for. The team and season are the panel's. */
export type PowerChoice = Omit<paths['/api/power-filter']['get']['parameters']['query'], 'team' | 'season'>
export type RiderClass = Schemas['RiderClass']
export type RiderClassKey = NonNullable<RiderClass['rider_class']>
export type SeriesRequest = Schemas['SeriesRequest']
export type SummaryRequest = Schemas['SummaryRequest']
export type SummaryResult = Schemas['SummaryResult']
export type Granularity = Schemas['SummaryRequest']['granularity']
export type User = Schemas['User']
export type ManagedUser = Schemas['ManagedUser']
export type UserChanges = Schemas['UpdateUserRequest']
export type View = Schemas['View']
export type ViewInput = Schemas['ViewInput']
export type Graph = Schemas['Graph']
export type GraphInput = Schemas['GraphInput']
export type MetricInfo = Schemas['MetricInfo']
export type Position = Schemas['Position']
export type RiderLocation = Schemas['RiderLocation']
export type Route = Schemas['Route']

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

/** The server refused the request. Its message can be shown to the user, like that of every error from `send`. */
export class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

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
    throw new ApiError(
      typeof body?.detail === 'string' ? body.detail : `The server returned an error (HTTP ${response.status}).`,
      response.status,
    )
  }
  return response
}

const getJson = async <T>(path: string, signal?: AbortSignal): Promise<T> => (await send(path, { signal })).json()

const sendBody = (method: 'POST' | 'PUT' | 'PATCH', path: string, body?: object, signal?: AbortSignal) =>
  send(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })

const sendJson = async <T>(method: 'POST' | 'PUT', path: string, body: object, signal?: AbortSignal): Promise<T> =>
  (await sendBody(method, path, body, signal)).json()

export const postLogin = (email: string, password: string) =>
  sendJson<Schemas['LoginResult']>('POST', '/api/auth/login', { email, password })

/** Resolves when the request is saved. The answer doesn't say whether the email already has an account. */
export async function postSignup(request: Schemas['SignupRequest']): Promise<void> {
  await sendJson('POST', '/api/auth/signup', request)
}

export const getMe = (signal: AbortSignal) => getJson<User>('/api/auth/me', signal)

export const getPins = (signal?: AbortSignal) => getJson<number[]>('/api/pins', signal)
export const getViews = (signal?: AbortSignal) => getJson<View[]>('/api/views', signal)
export const getGraphs = (signal?: AbortSignal) => getJson<Graph[]>('/api/graphs', signal)

export const getTeams = (signal: AbortSignal) => getJson<Team[]>('/api/teams', signal)

const rosterQuery = (team: TeamKey, season: number, { start, end }: DateRange) =>
  new URLSearchParams({ team, season: String(season), start_date: start, end_date: end })

export const getRiders = (team: TeamKey, season: number, dates: DateRange, signal: AbortSignal) =>
  getJson<Rider[]>(`/api/riders?${rosterQuery(team, season, dates)}`, signal)

export const getRiderClasses = (team: TeamKey, season: number, dates: DateRange, signal: AbortSignal) =>
  getJson<RiderClass[]>(`/api/rider-classes?${rosterQuery(team, season, dates)}`, signal)

export const getBenchmarks = (signal: AbortSignal) => getJson<Benchmark[]>('/api/power-benchmarks', signal)

export function getPowerFilter(team: TeamKey, season: number, choice: PowerChoice, signal: AbortSignal) {
  const query = new URLSearchParams({ team, season: String(season), ...choice })
  return getJson<PowerFilterResult>(`/api/power-filter?${query}`, signal)
}

const ridersQuery = (riderIds: number[]) => riderIds.map((id) => ['rider_ids', String(id)])

export const getLocations = (riderIds: number[], signal: AbortSignal) =>
  getJson<RiderLocation[]>(`/api/maps/locations?${new URLSearchParams(ridersQuery(riderIds))}`, signal)

export const getRoutes = (riderIds: number[], day: string, signal: AbortSignal) =>
  getJson<Route[]>(`/api/maps/routes?${new URLSearchParams([...ridersQuery(riderIds), ['day', day]])}`, signal)

export const getSummary = (request: SummaryRequest, signal: AbortSignal) =>
  sendJson<SummaryResult>('POST', '/api/summary', request, signal)

export const getMetrics = (signal: AbortSignal) => getJson<MetricInfo[]>('/api/metrics', signal)

/** Pins or unpins one rider. Doing it twice changes nothing. */
export async function savePin(riderId: number, isPinned: boolean): Promise<void> {
  await send(`/api/pins/${riderId}`, { method: isPinned ? 'PUT' : 'DELETE' })
}

export const createView = (view: ViewInput) => sendJson<View>('POST', '/api/views', view)
export const updateView = (viewId: number, view: ViewInput) => sendJson<View>('PUT', `/api/views/${viewId}`, view)

export const createGraph = (graph: GraphInput) => sendJson<Graph>('POST', '/api/graphs', graph)
export const updateGraph = (graphId: number, graph: GraphInput) => sendJson<Graph>('PUT', `/api/graphs/${graphId}`, graph)

export async function deleteView(viewId: number): Promise<void> {
  await send(`/api/views/${viewId}`, { method: 'DELETE' })
}

export async function deleteGraph(graphId: number): Promise<void> {
  await send(`/api/graphs/${graphId}`, { method: 'DELETE' })
}

// --- Accounts, for admins only

export const getUsers = (signal: AbortSignal) => getJson<ManagedUser[]>('/api/admin/users', signal)

const changeUser = async (userId: number, action: 'approve' | 'reject' | 'deactivate' | 'activate', body?: object) => {
  await sendBody('POST', `/api/admin/users/${userId}/${action}`, body)
}

export const approveUser = (userId: number, role: ManagedUser['role']) => changeUser(userId, 'approve', { role })
export const rejectUser = (userId: number) => changeUser(userId, 'reject')
export const deactivateUser = (userId: number) => changeUser(userId, 'deactivate')
export const activateUser = (userId: number) => changeUser(userId, 'activate')

export async function updateUser(userId: number, changes: UserChanges): Promise<void> {
  await sendBody('PATCH', `/api/admin/users/${userId}`, changes)
}
