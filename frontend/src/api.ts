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

// --- One rider --------------------------------------------------------------------------

export type Relation = 'with_team' | 'before_joining' | 'after_leaving' | 'gap'

export type RiderSeason = {
  season: number
  relation: Relation
  role: TeamRole | null
  team_name: string | null
  status: string | null
  rides: number
  hours: number | null
}

export type RiderProfile = {
  id: number
  name: string
  nation: string | null
  age: number | null
  first_team_season: number
  last_team_season: number
  seasons: RiderSeason[]
}

export type Ride = {
  id: number
  start: string
  title: string | null
  is_race: boolean
  hours: number | null
  distance_km: number | null
  elevation_m: number | null
  tss: number | null
  intensity_factor: number | null
  avg_power: number | null
  normalized_power: number | null
  avg_hr: number | null
  has_power_curve: boolean
  /** Average heart rate taken from the minute data (the ride summary had none). */
  hr_from_minutes: boolean
}

export type Week = { start: string; rides: number; hours: number; distance_km: number; tss: number }

export type RidesSummary = {
  rides: number
  races: number
  hours: number
  distance_km: number
  elevation_m: number
  tss: number
  power_curve: number | null
  heart_rate: number | null
  first_ride: string | null
  last_ride: string | null
}

export type RiderRides = {
  season: number
  relation: Relation
  summary: RidesSummary
  weeks: Week[]
  rides: Ride[]
}

export const getRider = (id: number, signal?: AbortSignal) => getJson<RiderProfile>(`/api/riders/${id}`, signal)

export const getRiderRides = (id: number, season: number, signal?: AbortSignal) =>
  getJson<RiderRides>(`/api/riders/${id}/rides?season=${encodeURIComponent(season)}`, signal)

// --- One ride -----------------------------------------------------------------------------

export type BestPower = { seconds: number; watts: number }

export type RidePoint = {
  minute: number
  power: number | null
  heart_rate: number | null
  cadence: number | null
  speed_kmh: number | null
  altitude_m: number | null
  distance_km: number | null
  left_pct: number | null
  temperature_c: number | null
  lat: number | null
  lon: number | null
}

export type RideDetail = {
  id: number
  rider_id: number
  rider_name: string
  start: string
  title: string | null
  is_race: boolean
  summary: {
    hours: number | null
    distance_km: number | null
    elevation_m: number | null
    tss: number | null
    intensity_factor: number | null
    avg_power: number | null
    normalized_power: number | null
    avg_hr: number | null
    avg_hr_source: 'summary' | 'minutes' | null
  }
  best_power: BestPower[]
  points: RidePoint[]
  route_ends_hidden: boolean
}

export const getRide = (id: number, signal?: AbortSignal) => getJson<RideDetail>(`/api/rides/${id}`, signal)

// --- Power curve ---------------------------------------------------------------------------

export type CurvePoint = {
  seconds: number
  watts: number
  wkg: number | null
  weight_kg: number | null
  weight_source: 'measured' | 'profile' | null
  ride_id: number
  date: string
}

export type SeasonCurve = {
  season: number
  relation: Relation
  rides: number
  rides_with_power: number
  points: CurvePoint[]
}

export type TeamBand = { seconds: number; riders: number; p25_wkg: number; p50_wkg: number; p75_wkg: number }

export type PowerCurve = {
  rider_id: number
  season: SeasonCurve
  previous: SeasonCurve | null
  team: TeamBand[]
}

export const getPowerCurve = (id: number, season: number, signal?: AbortSignal) =>
  getJson<PowerCurve>(`/api/riders/${id}/power-curve?season=${encodeURIComponent(season)}`, signal)

// --- Training load -------------------------------------------------------------------------

export type FormZone = 'very_tired' | 'building' | 'neutral' | 'fresh' | 'losing_fitness'

export type LoadDay = { date: string; tss: number; estimated_tss: number; fitness: number; fatigue: number; form: number }

export type TrainingLoad = {
  season: number
  relation: Relation
  summary: {
    last_day: string
    fitness: number
    fatigue: number
    form: number
    form_zone: FormZone
    ramp_7d: number
    peak: { date: string; fitness: number } | null
    zone_days: Record<FormZone, number>
    rides: number
    estimated_rides: number
    warm_up_rides: number
  } | null
  days: LoadDay[]
}

export const getTrainingLoad = (id: number, season: number, signal?: AbortSignal) =>
  getJson<TrainingLoad>(`/api/riders/${id}/training-load?season=${encodeURIComponent(season)}`, signal)

// --- Wellness ------------------------------------------------------------------------------

export type WellnessDay = {
  date: string
  hrv: number | null
  resting_hr: number | null
  sleep_hours: number | null
  deep_h: number | null
  light_h: number | null
  rem_h: number | null
  awake_h: number | null
  weight_kg: number | null
  spo2: number | null
  hrv_7d: number | null
  resting_hr_7d: number | null
  sleep_hours_7d: number | null
  weight_kg_7d: number | null
}

export type WellnessKey = 'hrv' | 'resting_hr' | 'sleep_hours' | 'weight_kg' | 'spo2'

export type Wellness = {
  season: number
  relation: Relation
  season_days: number
  measures: Record<WellnessKey, { days: number; median: number | null }>
  latest_weight: { date: string; kg: number } | null
  hrv_other_scale_dropped: number
  days: WellnessDay[]
}

export const getWellness = (id: number, season: number, signal?: AbortSignal) =>
  getJson<Wellness>(`/api/riders/${id}/wellness?season=${encodeURIComponent(season)}`, signal)

// --- Questionnaire and coach ratings ---------------------------------------------------------

/** The seven daily questions, all 0–10 with 10 the good end. */
export type QuestionKey = 'sleep_quality' | 'rested' | 'desire_to_train' | 'freshness' | 'mood' | 'training_satisfaction' | 'calm'

export type AnswerDay = Record<QuestionKey, number | null> & {
  date: string
  sleep_hours: number | null
  bedtime: string | null
  wake_time: string | null
  travel_hours: number | null
}

export type CoachWeek = { start: string; rating: number; ratings: { coach: string; rating: number }[] }

export type Questionnaire = {
  season: number
  relation: Relation
  season_days: number
  names_used: string[]
  names_to_review: string[]
  answered_days: number
  measures: Record<QuestionKey | 'sleep_hours', { days: number; median: number | null }>
  satisfaction_blanks: number
  travel_days: number
  travel_hours: number
  coach_weeks: CoachWeek[]
  coach_median: number | null
  questionnaire_ends: string | null
  coach_ends: string | null
  days: AnswerDay[]
}

export const getQuestionnaire = (id: number, season: number, signal?: AbortSignal) =>
  getJson<Questionnaire>(`/api/riders/${id}/questionnaire?season=${encodeURIComponent(season)}`, signal)

// --- Health (illness, injury, crash, equipment reports) ---------------------------------------

export type HealthKind = 'illness' | 'injury' | 'crash' | 'equipment'

export type HealthEpisode = {
  kind: HealthKind
  items: string[]
  start: string
  end: string
  reports: number
  /** Severity 0 none – 10 worst (illness and injury). */
  peak: number | null
  /** Training disrupted on any day; null when the form didn't ask (before Dec 2022). */
  disrupted: boolean | null
  resolved: boolean | null
}

export type HealthCell = { date: string; kind: HealthKind; severity: number | null; items: string[]; disrupted: boolean | null }

export type RiderHealth = {
  season: number
  relation: Relation
  names_used: string[]
  names_to_review: string[]
  counts: Record<HealthKind, { episodes: number; days: number; days_disrupted: number }>
  days_disrupted: number
  disruption_asked_from: string
  data_ends: string | null
  episodes: HealthEpisode[]
  cells: HealthCell[]
}

export const getRiderHealth = (id: number, season: number, signal?: AbortSignal) =>
  getJson<RiderHealth>(`/api/riders/${id}/health?season=${encodeURIComponent(season)}`, signal)

// --- Races (team race-results form) -----------------------------------------------------------

export type RaceResult = {
  date: string
  race: string
  slug: string
  /** "Stage 12 (ITT)", "Prologue"; null for a one-day race. */
  stage: string | null
  stage_number: number | null
  race_class: string | null
  /** null: the typed name isn't matched to a rider yet. */
  rider_id: number | null
  rider_name: string
  /** F finished, DNF, DNS, OTL (outside time limit). */
  status: string | null
  rank: number | null
  gap_s: number | null
  uci_points: number
  gc_rank: number | null
  gc_gap_s: number | null
  gc_uci_points: number
  ds_fitness: number | null
  ds_race_iq: number | null
  ds_health: number | null
  ds_attitude: number | null
  /** Average of the DS ratings given, 0–5. */
  ds_score: number | null
  ds_expectations: 'Below' | 'Met' | 'Above' | null
  self_fitness: number | null
  self_performance: number | null
  self_plan_execution: number | null
  self_score: number | null
  duration_s: number | null
  distance_km: number | null
  climbing_m: number | null
  avg_power: number | null
  normalized_power: number | null
  intensity_factor: number | null
  tss: number | null
  kj: number | null
  temp_avg: number | null
  mass_kg: number | null
  best: { seconds: number; watts: number | null; wkg: number | null }[]
}

export type Expectations = Record<'Below' | 'Met' | 'Above', number>

export type RaceSummary = {
  slug: string
  name: string
  race_class: string | null
  start: string
  end: string
  stage_race: boolean
  days: number
  riders: number
  best: { rank: number; rider_name: string; rider_id: number | null; stage: string | null } | null
  wins: number
  podiums: number
  uci_points: number
  expectations: Expectations
}

export type RaceList = {
  season: number
  seasons: number[]
  data_ends: string | null
  totals: {
    races: number
    race_days: number
    rider_days: number
    wins: number
    podiums: number
    uci_points: number
    expectations: Expectations
    unmatched_rows: number
    without_team_rows: number
  }
  races: RaceSummary[]
}

export type RaceDetail = {
  season: number
  slug: string
  name: string
  race_class: string | null
  start: string
  end: string
  stage_race: boolean
  results: RaceResult[]
}

export type RiderRaces = { season: number; rider_id: number; results: RaceResult[] }

/** `team`: only that team's riders. Results without a team are left out and counted in `without_team_rows`. */
export const getRaces = (season: number | null, team: TeamRole | null, signal?: AbortSignal) => {
  const query = [season && `season=${encodeURIComponent(season)}`, team && `team=${encodeURIComponent(team)}`].filter(Boolean)
  return getJson<RaceList>(query.length ? `/api/races?${query.join('&')}` : '/api/races', signal)
}

export const getRace = (season: number, slug: string, signal?: AbortSignal) =>
  getJson<RaceDetail>(`/api/races/${encodeURIComponent(season)}/${encodeURIComponent(slug)}`, signal)

export const getRiderRaces = (id: number, season: number, signal?: AbortSignal) =>
  getJson<RiderRaces>(`/api/riders/${id}/races?season=${encodeURIComponent(season)}`, signal)

// --- Analytics --------------------------------------------------------------------------------

export type TrainingWeek = { start: string; rides: number; hours: number; tss: number; riders: number }

export type WeeklyTraining = {
  season: number
  team: TeamRole | null
  riders: number
  /** The last day with a ride in the database. Weeks after it are left out (no data, not zero). */
  data_ends: string | null
  weeks: TrainingWeek[]
}

export const getWeeklyTraining = (season: number, team: TeamRole | null, signal?: AbortSignal) =>
  getJson<WeeklyTraining>(
    `/api/analytics/weekly-training?season=${encodeURIComponent(season)}${team ? `&team=${encodeURIComponent(team)}` : ''}`,
    signal,
  )

// --- Compare ----------------------------------------------------------------------------------

export type ComparePower = {
  seconds: number
  watts: number | null
  wkg: number | null
  /** Share of the season's team riders with a lower best, 0–100. */
  rank: number | null
  date: string | null
  ride_id: number | null
}

export type CompareRider = {
  id: number
  name: string
  role: string
  age: number | null
  nation: string | null
  rides: number
  hours: number | null
  tss: number | null
  power: ComparePower[]
  peak_fitness: number | null
  peak_fitness_date: string | null
  resting_hr: number | null
  sleep_hours: number | null
  weight_kg: number | null
  wellness_days: number
  answered_days: number
  freshness: number | null
  mood: number | null
  coach_rating: number | null
  race_days: number
  best_rank: number | null
  ds_score: number | null
  ds_met: number | null
  illnesses: number
  injuries: number
  crashes: number
  days_disrupted: number
}

export type Compare = {
  season: number
  team_riders: number
  team: { seconds: number; riders: number; p10_wkg: number; p50_wkg: number; p90_wkg: number }[]
  riders: CompareRider[]
}

export const getCompare = (season: number, riders: number[], signal?: AbortSignal) =>
  getJson<Compare>(`/api/compare?season=${encodeURIComponent(season)}&riders=${riders.join(',')}`, signal)

// --- Data quality ------------------------------------------------------------------------------

export type DataSource = { key: string; label: string; unit: string; first: string | null; last: string | null; per_season: Record<string, number> }

export type FormName = {
  name: string
  rows: number
  tables: string[]
  first_date: string | null
  last_date: string | null
  suggestion: string | null
  method: string | null
  note: string | null
}

export type DoubleUpload = {
  rider_id: number
  rider_name: string
  first_ride: number
  second_ride: number
  start: string
  minutes_apart: number
  hours: number
  other_hours: number
  exact: boolean
}

export type DataQuality = {
  generated: string
  seasons: number[]
  sources: DataSource[]
  name_summary: { status: string; names: number; rows: number }[]
  names_to_review: FormName[]
  names_unmatched: FormName[]
  roster_gaps: FormName[]
  not_riders: FormName[]
  duplicate_riders: { other_id: number; rider_id: number; name: string; reason: string }[]
  double_uploads_per_season: Record<string, number>
  double_uploads_total: number
  double_uploads_exact: number
  double_uploads_latest: DoubleUpload[]
  cleaning: { rule: string; rows: number; action: string }[]
  race_names_lost_accents: { name: string; rows: number }[]
}

export const getDataQuality = (signal?: AbortSignal) => getJson<DataQuality>('/api/data-quality', signal)
