import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PowerCurve, Questionnaire, Ride, RiderHealth, RiderProfile, RiderRides, TrainingLoad, Wellness } from '../../api'
import { PageTitleContext, type PageTitle } from '../../layout/pageTitle'

// ECharts can't draw in jsdom: stand in a figure that shows the summary.
vi.mock('../../charts/Chart', () => ({
  Chart: ({ summary }: { summary: string }) => <div role="img" aria-label={summary} />,
}))

const { RiderPage } = await import('./RiderPage')

const PROFILE: RiderProfile = {
  id: 7,
  name: 'Ada Rider',
  nation: 'Israel',
  age: 29,
  first_team_season: 2023,
  last_team_season: 2024,
  seasons: [
    { season: 2024, relation: 'with_team', role: 'main', team_name: 'Main Team', status: 'rider', rides: 2, hours: 6 },
    { season: 2023, relation: 'with_team', role: 'main', team_name: 'Main Team', status: 'rider', rides: 0, hours: null },
    { season: 2020, relation: 'before_joining', role: null, team_name: null, status: null, rides: 1, hours: 2 },
  ],
}

function ride(over: Partial<Ride>): Ride {
  return {
    id: 1,
    start: '2024-03-02T09:00:00',
    title: 'Endurance',
    is_race: false,
    hours: 3,
    distance_km: 90,
    elevation_m: 1200,
    tss: 150,
    intensity_factor: 0.68,
    avg_power: 210,
    normalized_power: 240,
    avg_hr: null,
    has_power_curve: true,
    hr_from_minutes: false,
    ...over,
  }
}

const weeks = [{ start: '2024-02-26', rides: 2, hours: 6, distance_km: 180, tss: 300 }]

const RIDES: Record<number, RiderRides> = {
  2024: {
    season: 2024,
    relation: 'with_team',
    summary: { rides: 2, races: 1, hours: 6, distance_km: 180, elevation_m: 2400, tss: 300, power_curve: 1, heart_rate: 0, first_ride: '2024-03-01T09:00:00', last_ride: '2024-03-02T09:00:00' },
    weeks,
    rides: [ride({}), ride({ id: 2, start: '2024-03-01T09:00:00', title: 'Stage 1', is_race: true })],
  },
  2020: {
    season: 2020,
    relation: 'before_joining',
    summary: { rides: 1, races: 0, hours: 2, distance_km: 60, elevation_m: 500, tss: 90, power_curve: 0, heart_rate: 1, first_ride: '2020-05-01T09:00:00', last_ride: '2020-05-01T09:00:00' },
    weeks,
    rides: [ride({ id: 3, start: '2020-05-01T09:00:00', avg_power: null, normalized_power: null, avg_hr: 140 })],
  },
}

const point = (seconds: number, watts: number, ride_id = 1, date = '2024-03-02') => ({
  seconds, watts, wkg: +(watts / 65).toFixed(2), weight_kg: 65, weight_source: 'measured' as const, ride_id, date,
})

const CURVES: Record<number, PowerCurve> = {
  2024: {
    rider_id: 7,
    season: { season: 2024, relation: 'with_team', rides: 2, rides_with_power: 2, points: [point(5, 1200, 2, '2024-03-01'), point(1200, 360)] },
    previous: null,
    team: [{ seconds: 1200, riders: 20, p25_wkg: 5.2, p50_wkg: 5.6, p75_wkg: 6.0 }],
  },
  2020: {
    rider_id: 7,
    season: { season: 2020, relation: 'before_joining', rides: 1, rides_with_power: 0, points: [] },
    previous: null,
    team: [],
  },
}

const day = (date: string, fitness: number, fatigue: number, form: number) => ({ date, tss: 100, estimated_tss: 0, fitness, fatigue, form })

const LOADS: Record<number, TrainingLoad> = {
  2024: {
    season: 2024,
    relation: 'with_team',
    summary: {
      last_day: '2024-12-31', fitness: 95.7, fatigue: 128.1, form: -24.5, form_zone: 'building', ramp_7d: 3.3,
      peak: { date: '2024-09-07', fitness: 153.3 },
      zone_days: { very_tired: 109, building: 80, neutral: 56, fresh: 50, losing_fitness: 71 },
      rides: 2, estimated_rides: 1, warm_up_rides: 0,
    },
    days: [day('2024-12-30', 95, 125, -28), day('2024-12-31', 95.7, 128.1, -24.5)],
  },
  2020: { season: 2020, relation: 'before_joining', summary: null, days: [] },
}

const wday = (date: string, over: Partial<Wellness['days'][number]> = {}) => ({
  date, hrv: 100, resting_hr: 38, sleep_hours: 8, deep_h: 1.5, light_h: 4.5, rem_h: 2, awake_h: 0.5, weight_kg: null, spo2: null,
  hrv_7d: null, resting_hr_7d: null, sleep_hours_7d: null, weight_kg_7d: null, ...over,
})

const WELLNESS: Record<number, Wellness> = {
  2024: {
    season: 2024,
    relation: 'with_team',
    season_days: 366,
    measures: {
      hrv: { days: 2, median: 101 }, resting_hr: { days: 2, median: 38 }, sleep_hours: { days: 2, median: 8.05 },
      weight_kg: { days: 0, median: null }, spo2: { days: 0, median: null },
    },
    latest_weight: null,
    hrv_other_scale_dropped: 3,
    days: [wday('2024-03-01'), wday('2024-03-02', { hrv: 102, sleep_hours: 8.1 })],
  },
  2020: {
    season: 2020, relation: 'before_joining', season_days: 366,
    measures: { hrv: { days: 0, median: null }, resting_hr: { days: 0, median: null }, sleep_hours: { days: 0, median: null }, weight_kg: { days: 0, median: null }, spo2: { days: 0, median: null } },
    latest_weight: null, hrv_other_scale_dropped: 0, days: [],
  },
}

const qday = (date: string, over: Partial<Questionnaire['days'][number]> = {}) => ({
  date, sleep_quality: 7, rested: 6, desire_to_train: 7, freshness: 5, mood: 7, training_satisfaction: 6, calm: 8,
  sleep_hours: 8.5, bedtime: '23:00', wake_time: '07:30', travel_hours: 0, ...over,
})
const noMeasures = () =>
  Object.fromEntries(
    ['sleep_quality', 'rested', 'desire_to_train', 'freshness', 'mood', 'training_satisfaction', 'calm', 'sleep_hours'].map((k) => [k, { days: 0, median: null }]),
  ) as Questionnaire['measures']

const QUESTIONNAIRE: Record<number, Questionnaire> = {
  2024: {
    season: 2024, relation: 'with_team', season_days: 366,
    names_used: ['Rider Seven', 'SEVEN Rider'], names_to_review: ['Sevn Rider'],
    answered_days: 2,
    measures: { ...noMeasures(), freshness: { days: 2, median: 5.5 }, mood: { days: 2, median: 7 }, sleep_hours: { days: 2, median: 8.5 } },
    satisfaction_blanks: 0, travel_days: 1, travel_hours: 4,
    coach_weeks: [{ start: '2024-02-26', rating: 8, ratings: [{ coach: 'Pat Coach', rating: 8 }] }],
    coach_median: 8,
    questionnaire_ends: '2024-08-14', coach_ends: '2025-01-21',
    days: [qday('2024-03-01'), qday('2024-03-02', { freshness: 6, travel_hours: 4 })],
  },
  2020: {
    season: 2020, relation: 'before_joining', season_days: 366, names_used: [], names_to_review: [], answered_days: 0,
    measures: noMeasures(), satisfaction_blanks: 0, travel_days: 0, travel_hours: 0, coach_weeks: [], coach_median: null,
    questionnaire_ends: '2024-08-14', coach_ends: '2025-01-21', days: [],
  },
}

const noCounts = () =>
  Object.fromEntries(['illness', 'injury', 'crash', 'equipment'].map((k) => [k, { episodes: 0, days: 0, days_disrupted: 0 }])) as RiderHealth['counts']

const HEALTH: Record<number, RiderHealth> = {
  2024: {
    season: 2024, relation: 'with_team', names_used: ['Rider Seven'], names_to_review: [],
    counts: { ...noCounts(), illness: { episodes: 1, days: 2, days_disrupted: 1 }, crash: { episodes: 1, days: 1, days_disrupted: 0 } },
    days_disrupted: 1, disruption_asked_from: '2022-12-02', data_ends: '2024-10-18',
    episodes: [
      { kind: 'crash', items: ['Crash'], start: '2024-05-01', end: '2024-05-01', reports: 1, peak: null, disrupted: null, resolved: null },
      { kind: 'illness', items: ['Fever', 'Sore throat'], start: '2024-03-01', end: '2024-03-02', reports: 2, peak: 7, disrupted: true, resolved: null },
    ],
    cells: [
      { date: '2024-03-01', kind: 'illness', severity: 7, items: ['Fever', 'Sore throat'], disrupted: true },
      { date: '2024-03-02', kind: 'illness', severity: 4, items: ['Sore throat'], disrupted: false },
      { date: '2024-05-01', kind: 'crash', severity: null, items: ['Crash'], disrupted: null },
    ],
  },
  2020: {
    season: 2020, relation: 'before_joining', names_used: ['Rider Seven'], names_to_review: [], counts: noCounts(), days_disrupted: 0,
    disruption_asked_from: '2022-12-02', data_ends: '2024-10-18', episodes: [], cells: [],
  },
}

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockImplementation(async (url: string) => {
    const u = new URL(url, 'http://x')
    if (u.pathname === '/api/riders/7') return Response.json(PROFILE)
    if (u.pathname === '/api/riders/7/rides') return Response.json(RIDES[Number(u.searchParams.get('season'))])
    if (u.pathname === '/api/riders/7/power-curve') return Response.json(CURVES[Number(u.searchParams.get('season'))])
    if (u.pathname === '/api/riders/7/training-load') return Response.json(LOADS[Number(u.searchParams.get('season'))])
    if (u.pathname === '/api/riders/7/wellness') return Response.json(WELLNESS[Number(u.searchParams.get('season'))])
    if (u.pathname === '/api/riders/7/races') return Response.json({ season: Number(u.searchParams.get('season')), rider_id: 7, results: [] })
    if (u.pathname === '/api/riders/7/health') return Response.json(HEALTH[Number(u.searchParams.get('season'))])
    if (u.pathname === '/api/riders/7/questionnaire') return Response.json(QUESTIONNAIRE[Number(u.searchParams.get('season'))])
    return Response.json({ detail: 'No team rider with this id.' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

function Shell({ children }: { children: React.ReactNode }) {
  const [title, setTitle] = useState<PageTitle | null>(null)
  const location = useLocation()
  return (
    <PageTitleContext.Provider value={setTitle}>
      <output data-testid="title">{title ? `${title.back?.label} > ${title.title} (${title.back?.to})` : ''}</output>
      <output data-testid="where">{location.pathname + location.search}</output>
      {children}
    </PageTitleContext.Provider>
  )
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Shell>
        <Routes>
          <Route path="/riders/:riderId" element={<RiderPage />} />
        </Routes>
      </Shell>
    </MemoryRouter>,
  )
}

describe('RiderPage', () => {
  it('opens on the latest team season with rides, names itself and links back to that season', async () => {
    renderAt('/riders/7')
    expect(await screen.findByRole('cell', { name: /Endurance/ })).toBeInTheDocument()
    expect(screen.getByLabelText('Season')).toHaveValue('2024')
    await waitFor(() => expect(screen.getByTestId('title')).toHaveTextContent('Riders > Ada Rider (/riders?season=2024)'))
    expect(screen.getByText('Israel, age 29 in 2024, on the team 2023–2024')).toBeInTheDocument()

    const strip = screen.getByLabelText('Ada Rider, 2024 in numbers')
    expect(within(strip).getByText('300')).toBeInTheDocument()
    // Race badge from the title; no heart rate this season, so no HR column and a note.
    expect(within(screen.getByRole('cell', { name: /Stage 1/ })).getByText('Race')).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /Avg HR/ })).not.toBeInTheDocument()
    expect(screen.getByText(/No heart rate for these rides in 2024/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Hours per week/ })).toBeInTheDocument()
  })

  it('marks seasons from before joining, and keeps the season in the address', async () => {
    const user = userEvent.setup()
    renderAt('/riders/7')
    await screen.findByRole('cell', { name: /Endurance/ })
    expect(screen.getByRole('option', { name: '2020, before joining' })).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Season'), '2020')
    expect(await screen.findByRole('note')).toHaveTextContent('Before joining the team')
    expect(screen.getByTestId('where')).toHaveTextContent('/riders/7?season=2020')
    expect(screen.getByRole('columnheader', { name: /Avg HR/ })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /Avg power/ })).not.toBeInTheDocument()
    // Not a team season: the way back goes to the Riders list without a season.
    await waitFor(() => expect(screen.getByTestId('title')).toHaveTextContent('(/riders)'))
  })

  it('switches the weekly measure', async () => {
    const user = userEvent.setup()
    renderAt('/riders/7')
    await screen.findByRole('cell', { name: /Endurance/ })
    await user.click(screen.getByRole('radio', { name: 'TSS' }))
    expect(screen.getByText('TSS per week, Monday to Sunday, 2024')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('measure=tss')
  })

  it('says so when the rider is not one of ours', async () => {
    renderAt('/riders/1')
    expect(await screen.findByText('No team rider with this id')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Riders' })).toHaveAttribute('href', '/riders')
  })

  it('shows the season power curve with its bests linked to their rides', async () => {
    const user = userEvent.setup()
    renderAt('/riders/7')
    const table = await screen.findByRole('table', { name: /Season bests in 2024, W\/kg/ })
    expect(within(table).getByText('18.46')).toBeInTheDocument() // 1200 W / 65 kg
    expect(within(table).getByText('5.20–6.00')).toBeInTheDocument() // team middle half at 20 min
    expect(within(table).getByRole('link', { name: '1 Mar 2024' })).toHaveAttribute('href', '/riders/7/rides/2')
    expect(screen.getByRole('img', { name: /Power curve, 2024 season bests: 5 s 18.46/ })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Watts' }))
    expect(screen.getByTestId('where')).toHaveTextContent('power=w')
    expect(await screen.findByRole('table', { name: /Season bests in 2024, watts/ })).toHaveTextContent('1,200')
    expect(screen.queryByText('Team middle half')).not.toBeInTheDocument()
  })

  it('shows one message for a season without a power curve', async () => {
    renderAt('/riders/7?season=2020')
    expect(await screen.findByText('No power curve for 2020')).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Watts' })).not.toBeInTheDocument()
  })

  it('shows the training load numbers, zone days and honest notes', async () => {
    renderAt('/riders/7')
    const strip = await screen.findByLabelText('Training load on 31 Dec 2024')
    expect(within(strip).getByText('96')).toBeInTheDocument()
    expect(within(strip).getByText('\u221224')).toBeInTheDocument()
    expect(within(strip).getByText('Building')).toBeInTheDocument()
    expect(within(strip).getByText('7 Sept 2024')).toBeInTheDocument()
    const zones = screen.getByRole('list', { name: 'Days in each form zone, 2024' })
    expect(zones).toHaveTextContent(/Very tired\s*109\s*days/)
    expect(screen.getByText(/fitness builds from zero in January/)).toBeInTheDocument()
    expect(screen.getByText(/TSS estimated for 1 ride/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /fitness peaked at 96/ })).toBeInTheDocument()
  })

  it('says when a season has no training load', async () => {
    renderAt('/riders/7?season=2020')
    expect(await screen.findByText('No training load for 2020')).toBeInTheDocument()
  })

  it('shows wellness with how many days each measure was recorded', async () => {
    renderAt('/riders/7')
    const strip = await screen.findByLabelText('Wellness in 2024, typical values')
    expect(within(strip).getByText('101')).toBeInTheDocument()
    expect(within(strip).getAllByText('On 2 of 366 days')).toHaveLength(3)
    expect(within(strip).getByText('No data')).toBeInTheDocument() // no weight this season
    expect(screen.getByText(/No weight this season/)).toBeInTheDocument()
    expect(screen.getByText(/3 readings on another app's scale are left out/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Wellness in 2024: hrv on 2 days, typically 101 ms/ })).toBeInTheDocument()
  })

  it('explains seasons without wellness readings', async () => {
    renderAt('/riders/7?season=2020')
    expect(await screen.findByText('No wellness readings for 2020')).toBeInTheDocument()
  })

  it('shows questionnaire answers, coach ratings and which form names were used', async () => {
    renderAt('/riders/7')
    const strip = await screen.findByLabelText('Questionnaire in 2024, typical answers')
    expect(within(strip).getByText('of 366 in the season')).toBeInTheDocument()
    expect(within(strip).getByText('5.5')).toBeInTheDocument() // freshness
    expect(within(strip).getByText('1 travel day, 4 h')).toBeInTheDocument()
    expect(within(strip).getByText('1 week rated')).toBeInTheDocument()
    expect(screen.getByText(/The questionnaire data ends on/)).toBeInTheDocument()
    expect(screen.getByText(/Found in the forms as Rider Seven, SEVEN Rider/)).toBeInTheDocument()
    expect(screen.getByText(/Not used until confirmed in rider_names.csv: Sevn Rider/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Questionnaire answered on 2 of 366 days/ })).toBeInTheDocument()
  })

  it('shows health episodes with counts and a table', async () => {
    renderAt('/riders/7')
    const strip = await screen.findByLabelText('Health in 2024')
    expect(within(strip).getByText('2 days reported')).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Health episodes in 2024' })
    expect(within(table).getByText('Fever, Sore throat')).toBeInTheDocument()
    expect(within(table).getByText('1 Mar 2024 – 2 Mar 2024')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Health in 2024: 1 illness, 0 injuries, 1 crash, 0 equipment issues; training disrupted on 1 day/ })).toBeInTheDocument()
  })

  it('says when a season has no health reports', async () => {
    renderAt('/riders/7?season=2020')
    expect(await screen.findByText('No health reports for 2020')).toBeInTheDocument()
  })

  it('says when a rider has no matched form name', async () => {
    renderAt('/riders/7?season=2020')
    expect(await screen.findByText("This rider's name in the forms isn't matched yet")).toBeInTheDocument()
  })
})
