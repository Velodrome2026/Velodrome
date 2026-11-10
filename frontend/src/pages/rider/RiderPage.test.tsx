import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PowerCurve, Ride, RiderProfile, RiderRides } from '../../api'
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

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockImplementation(async (url: string) => {
    const u = new URL(url, 'http://x')
    if (u.pathname === '/api/riders/7') return Response.json(PROFILE)
    if (u.pathname === '/api/riders/7/rides') return Response.json(RIDES[Number(u.searchParams.get('season'))])
    if (u.pathname === '/api/riders/7/power-curve') return Response.json(CURVES[Number(u.searchParams.get('season'))])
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
})
