import { vi } from 'vitest'
import type {
  Benchmark,
  Graph,
  GraphInput,
  ManagedUser,
  MetricInfo,
  PowerFilterResult,
  Rider,
  RiderClass,
  SummaryRequest,
  SummaryResult,
  Team,
  User,
  View,
  ViewInput,
} from '../api'
import { result } from './chartData'
import { fakeMaps } from './fakeMaps'

/** One account per role. All have the same password. */
export const ACCOUNTS: Record<User['role'], User> = {
  admin: { user_id: 1, name: 'Dana Levi', email: 'dana@velodrome.test', role: 'admin' },
  coach: { user_id: 2, name: 'Noa Bar', email: 'noa@velodrome.test', role: 'coach' },
  guest: { user_id: 3, name: 'Gil Tal', email: 'gil@velodrome.test', role: 'guest' },
}
export const PASSWORD = 'correct horse'
export const tokenOf = (user: User) => `token-${user.user_id}`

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

const CLASSES: Record<string, RiderClass[]> = {
  'main 2026': [
    { rider_id: 1, rider_class: 'sprinter', strengths: ['sprinter'] },
    { rider_id: 2, rider_class: null, strengths: [] },
    { rider_id: 3, rider_class: 'all_rounder', strengths: ['puncher', 'time_trialist'] },
    { rider_id: 4, rider_class: 'domestique', strengths: [] },
    { rider_id: 5, rider_class: 'sprinter', strengths: ['sprinter'] },
  ],
  'main 2024': [
    { rider_id: 4, rider_class: 'climber', strengths: ['climber'] },
    { rider_id: 6, rider_class: 'domestique', strengths: [] },
  ],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** The same levels for every duration: 100 to 500 W, and 1 to 5 W/kg. */
const BENCHMARKS = (['W', 'W/kg'] as const).flatMap((unit) =>
  (['5s', '10s', '30s', '1min', '5min', '10min', '20min', '30min', '60min', '180min'] as const).map((duration): Benchmark => {
    const [p10, p25, p50, p75, p90] = [1, 2, 3, 4, 5].map((n) => (unit === 'W' ? n * 100 : n))
    return { duration, unit, p10, p25, p50, p75, p90 }
  }),
)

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

const metric = (key: string, name: string, unit: string, group: MetricInfo['group'], canSum = false): MetricInfo => ({
  key: key as MetricInfo['key'],
  name,
  unit,
  group,
  summaries: canSum ? ['sum', 'mean', 'max', 'min', 'count'] : ['mean', 'max', 'min', 'count'],
  data_until: '2026-12-24',
})

/** Some of the 54 metrics, of every group. */
export const METRICS: MetricInfo[] = [
  metric('distance_km', 'Distance', 'km', 'training', true),
  metric('elevation_gain_m', 'Elevation gain', 'm', 'training', true),
  metric('tss', 'TSS', 'TSS', 'training', true),
  metric('intensity_factor', 'Intensity factor (IF)', '', 'training'),
  metric('temperature_c', 'Temperature', '°C', 'training'),
  metric('power_5s_w', 'Best power 5 s', 'W', 'power'),
  metric('power_5s_wkg', 'Best power 5 s', 'W/kg', 'power'),
  metric('weight_kg', 'Weight (weigh-ins)', 'kg', 'weight'),
  metric('ride_weight_kg', 'Weight used for W/kg', 'kg', 'weight'),
  metric('sleep_hours', 'Sleep hours', 'h', 'wellness', true),
  metric('stress_level', 'Stress level', '', 'wellness'),
]

/** The three accounts, as the Users page gets them. */
export const managed = (user: User, over: Partial<ManagedUser> = {}): ManagedUser => ({
  ...user,
  status: 'active',
  created_on: '2026-12-01T10:00:00',
  ...over,
})

type Options = {
  /** All accounts. A change on the Users page also changes who is signed in. */
  users?: ManagedUser[]
  /** The graphs that the coach already has. */
  coachGraphs?: Graph[]
  /** The views that the coach already has. */
  coachViews?: View[]
  /** The pins that are already saved. */
  coachPins?: number[]
  adminPins?: number[]
  /** The classes of each roster: "main 2026". */
  classes?: Record<string, RiderClass[]>
  /** Answers the charts; it may wait or throw. */
  summary?: (request: SummaryRequest) => SummaryResult | Promise<SummaryResult>
  /** The riders that the power filter finds. */
  found?: number[]
  /** The level it compares with, instead of the one in the fake table. */
  threshold?: number
}

/** Answers like the real API: without a good token it refuses. */
export function fakeApi({
  users = Object.values(ACCOUNTS).map((user) => managed(user)),
  coachGraphs = [],
  coachViews = [],
  coachPins = [],
  adminPins = [],
  classes = CLASSES,
  summary = noValues,
  found = [],
  threshold,
}: Options = {}) {
  const pins = new Map([
    [ACCOUNTS.coach.user_id, coachPins],
    [ACCOUNTS.admin.user_id, adminPins],
  ])
  const views = new Map([[ACCOUNTS.coach.user_id, coachViews]])
  let lastViewId = Math.max(0, ...coachViews.map((view) => view.view_id))
  const graphs = new Map([[ACCOUNTS.coach.user_id, coachGraphs]])
  let lastGraphId = Math.max(0, ...coachGraphs.map((graph) => graph.graph_id))
  let accounts = users
  const userChanges: { method: string; path: string; body: unknown }[] = []
  /** The rules are the server's; a test makes a refusal with `fail`. */
  function answerUsers(path: string, { method = 'GET', body }: RequestInit) {
    if (method === 'GET') return json(accounts)
    const sent = body === undefined ? undefined : JSON.parse(String(body))
    userChanges.push({ method, path, body: sent })
    const [id, action] = path.replace('/api/admin/users/', '').split('/')
    const status = { approve: 'active', activate: 'active', deactivate: 'inactive' }[action]
    accounts =
      action === 'reject'
        ? accounts.filter((user) => user.user_id !== Number(id))
        : accounts.map((user) =>
            user.user_id === Number(id) ? { ...user, ...sent, ...(status && { status }) } : user,
          )
    return new Response(null, { status: 204 })
  }
  const waiting = new Map<string, () => void>()
  let holding = false
  const expired = new Set<string>()
  const failures = new Map<string, string>()
  const summaries: SummaryRequest[] = []
  function answerViews(user: User, path: string, { method = 'GET', body }: RequestInit) {
    const saved = views.get(user.user_id) ?? []
    if (method === 'GET') return json(saved)
    const viewId = method === 'POST' ? ++lastViewId : Number(path.split('/').at(-1))
    const others = saved.filter((view) => view.view_id !== viewId)
    if (method !== 'POST' && others.length === saved.length) {
      return json({ detail: "This item doesn't exist any more." }, 404)
    }
    if (method === 'DELETE') {
      views.set(user.user_id, others)
      return new Response(null, { status: 204 })
    }
    const view: View = { ...(JSON.parse(String(body)) as ViewInput), view_id: viewId }
    if (others.some((other) => other.name.toLowerCase() === view.name.toLowerCase())) {
      return json({ detail: 'You already use this name. Choose another one.' }, 409)
    }
    views.set(user.user_id, [...others, view].toSorted((a, b) => a.view_id - b.view_id))
    return json(view, method === 'POST' ? 201 : 200)
  }
  function answerGraphs(user: User, path: string, { method = 'GET', body }: RequestInit) {
    const saved = graphs.get(user.user_id) ?? []
    if (method === 'GET') return json(saved)
    const graphId = method === 'POST' ? ++lastGraphId : Number(path.split('/').at(-1))
    const others = saved.filter((graph) => graph.graph_id !== graphId)
    if (method !== 'POST' && others.length === saved.length) {
      return json({ detail: "This item doesn't exist any more." }, 404)
    }
    if (method === 'DELETE') {
      graphs.set(user.user_id, others)
      return new Response(null, { status: 204 })
    }
    const graph: Graph = { ...(JSON.parse(String(body)) as GraphInput), graph_id: graphId }
    if (others.some((other) => other.name.toLowerCase() === graph.name.toLowerCase())) {
      return json({ detail: 'You already use this name. Choose another one.' }, 409)
    }
    graphs.set(user.user_id, [...others, graph].toSorted((a, b) => a.graph_id - b.graph_id))
    return json(graph, method === 'POST' ? 201 : 200)
  }

  const fetch = vi.fn(async (path: string, init: RequestInit = {}) => {
    const url = new URL(path, 'http://test')
    const failure = failures.get(url.pathname)
    if (failure) {
      failures.delete(url.pathname)
      return json({ detail: failure }, 503)
    }
    if (url.pathname === '/api/auth/login') {
      const { email, password } = JSON.parse(String(init.body))
      const user = Object.values(ACCOUNTS).find((account) => account.email === email)
      if (!user || password !== PASSWORD) return json({ detail: 'Wrong email or password.' }, 401)
      expired.delete(tokenOf(user))
      return json({ access_token: tokenOf(user), expires_in_seconds: 43200, user })
    }
    if (url.pathname === '/api/auth/signup') return json(null, 202)
    const sent = new Headers(init.headers).get('Authorization')
    const known = Object.values(ACCOUNTS).find((account) => sent === `Bearer ${tokenOf(account)}`)
    const account = accounts.find(({ user_id }) => user_id === known?.user_id)
    const user: User | false = known !== undefined &&
      account?.status !== 'inactive' && { ...known, role: account?.role ?? known.role, name: account?.name ?? known.name }
    if (!user) return json({ detail: 'Not signed in.' }, 401)
    const isExpired = () => expired.has(tokenOf(user))
    if (isExpired()) return json({ detail: 'Session expired.' }, 401)
    if (url.pathname === '/api/auth/me') return json(user)
    if (url.pathname.startsWith('/api/admin/users')) {
      if (user.role !== 'admin') return json({ detail: 'Only admins can do this.' }, 403)
      return answerUsers(url.pathname, init)
    }
    if (user.role === 'guest') return json({ detail: 'Your account has no access to rider data.' }, 403)
    if (url.pathname === '/api/teams') return json(TEAMS)
    if (url.pathname === '/api/power-benchmarks') return json(BENCHMARKS)
    if (url.pathname === '/api/power-filter') {
      const { season, duration, unit, percentile } = Object.fromEntries(url.searchParams)
      const level = BENCHMARKS.find((b) => b.duration === duration && b.unit === unit)!
      const isPast = season !== '2026'
      const answer: PowerFilterResult = {
        start_date: isPast ? `${season}-09-30` : '2026-09-24',
        end_date: isPast ? `${season}-12-31` : '2026-12-24',
        threshold: threshold ?? level[`p${percentile}` as 'p10'],
        rider_ids: found,
      }
      return json(answer)
    }
    const saved = pins.get(user.user_id) ?? []
    if (url.pathname === '/api/pins') return json(saved)
    if (url.pathname.startsWith('/api/pins/')) {
      const riderId = Number(url.pathname.split('/').at(-1))
      const others = saved.filter((id) => id !== riderId)
      pins.set(user.user_id, init.method === 'PUT' ? [...others, riderId] : others)
      return new Response(null, { status: 204 })
    }
    if (url.pathname.startsWith('/api/graphs')) return answerGraphs(user, url.pathname, init)
    if (url.pathname === '/api/metrics') return json(METRICS)
    if (url.pathname.startsWith('/api/views')) return answerViews(user, url.pathname, init)
    if (url.pathname.startsWith('/api/maps/')) return json(fakeMaps(url))
    if (url.pathname === '/api/summary') {
      const request = JSON.parse(String(init.body)) as SummaryRequest
      summaries.push(request)
      try {
        return json(await summary(request))
      } catch (error) {
        return json({ detail: (error as Error).message }, 503)
      }
    }
    const roster = `${url.searchParams.get('team')} ${url.searchParams.get('season')}`
    const isClasses = url.pathname === '/api/rider-classes'
    // Ignores the abort signal on purpose: a cancelled answer can still arrive.
    if (holding) await new Promise<void>((resolve) => waiting.set(isClasses ? `classes ${roster}` : roster, resolve))
    if (isExpired()) return json({ detail: 'Session expired.' }, 401)
    return json(isClasses ? (classes[roster] ?? []) : ROSTERS[roster])
  })
  vi.stubGlobal('fetch', fetch)
  return {
    fetch,
    /** The addresses asked for so far, without the requests of the charts and the maps. */
    paths: () =>
      fetch.mock.calls
        .map(([path]) => path)
        .filter((path) => !/^\/api\/(summary$|power-benchmarks$|maps\/)/.test(path)),
    /** What the Users page changed so far. */
    userChanges,
    /** As if another admin rejected the request. */
    removeUser: (userId: number) => void (accounts = accounts.filter((user) => user.user_id !== userId)),
    /** The charts' requests so far. */
    summaries,
    /** From now on roster requests wait until release("main 2024"), and their classes until "classes main 2024". */
    hold: () => {
      holding = true
    },
    release: (roster: string) => waiting.get(roster)!(),
    /** Makes the next request to that path an error. */
    fail: (path: string, message: string) => void failures.set(path, message),
    storedPins: (role: 'coach' | 'admin' = 'coach') => pins.get(ACCOUNTS[role].user_id),
    storedViews: (role: 'coach' | 'admin' = 'coach') => views.get(ACCOUNTS[role].user_id) ?? [],
    storedGraphs: (role: 'coach' | 'admin' = 'coach') => graphs.get(ACCOUNTS[role].user_id) ?? [],
    /** Ends that user's token. */
    expire: (role: User['role']) => void expired.add(tokenOf(ACCOUNTS[role])),
    /** The paths that were asked for, without their query, and the token each request carried. */
    requests: () =>
      fetch.mock.calls.map(([path, init]) => ({
        path: path.split('?')[0],
        token: new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '') ?? null,
      })),
  }
}
