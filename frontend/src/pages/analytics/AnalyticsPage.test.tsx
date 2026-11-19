import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RaceList, Rider, RidersResponse, Season, WeeklyTraining } from '../../api'
import App from '../../App'

// ECharts can't draw in jsdom: stand in a figure that shows the summary.
vi.mock('../../charts/Chart', () => ({
  Chart: ({ summary }: { summary: string }) => <div role="img" aria-label={summary} />,
}))

const SEASONS: Season[] = [
  { season: 2023, riders: 3, development_riders: 1, main_team_name: 'Main Team' },
  { season: 2019, riders: 1, development_riders: 0, main_team_name: 'Old Team' },
]

function rider(over: Partial<Rider>): Rider {
  return {
    id: 1,
    name: 'Ada Rider',
    nation: 'Israel',
    age: 26,
    status: 'rider',
    role: 'main',
    team_name: 'Main Team',
    teams: [{ role: 'main', team_name: 'Main Team', start_date: '2023-01-01', stop_date: '2023-12-31' }],
    rides: 200,
    hours: 600,
    tss: 21000,
    last_ride: '2023-12-30T09:00:00',
    coverage: { power_curve: 0.8, heart_rate: 0, wellness_days: 120 },
    ...over,
  }
}

const RIDERS: RidersResponse = {
  season: 2023,
  summary: { riders: 3, riders_with_rides: 3, rides: 550, hours: 1700, power_curve: 0.8, last_ride: '2023-12-31T10:00:00' },
  riders: [
    rider({}),
    rider({ id: 2, name: 'Bo Rider', rides: 250, hours: 800 }),
    rider({ id: 3, name: 'Cy Young', role: 'development', rides: 100, hours: 300 }),
  ],
}

function races(team: string | null): RaceList {
  const main = team === 'main'
  return {
    season: 2023,
    seasons: [2025, 2024, 2023, 2022],
    data_ends: '2025-02-09',
    totals: {
      races: main ? 1 : 2,
      race_days: main ? 21 : 22,
      rider_days: 150,
      wins: 2,
      podiums: 4,
      uci_points: main ? 300 : 340,
      expectations: { Below: 3, Met: 16, Above: 7 },
      unmatched_rows: main ? 0 : 12,
      without_team_rows: main ? 14 : 0,
    },
    races: [
      {
        slug: 'tour', name: 'Tour', race_class: '2.UWT', start: '2023-07-01', end: '2023-07-23', stage_race: true, days: 21, riders: 8,
        best: null, wins: 2, podiums: 4, uci_points: 300, expectations: { Below: 3, Met: 16, Above: 7 },
      },
    ],
  }
}

function weekly(team: string | null): WeeklyTraining {
  return {
    season: 2023,
    team: team as WeeklyTraining['team'],
    riders: team === 'main' ? 2 : 3,
    data_ends: '2023-12-31',
    weeks: [
      { start: '2022-12-26', rides: 0, hours: 0, tss: 0, riders: 0 },
      { start: '2023-01-02', rides: 40, hours: team === 'main' ? 90 : 120, tss: 6000, riders: 3 },
    ],
  }
}

const fetchMock = vi.fn()
const requested = () => fetchMock.mock.calls.map((c) => String(c[0]))

beforeEach(() => {
  fetchMock.mockImplementation(async (url: string) => {
    const u = new URL(url, 'http://x')
    const season = Number(u.searchParams.get('season'))
    const team = u.searchParams.get('team')
    if (u.pathname === '/api/seasons') return Response.json(SEASONS)
    if (u.pathname === '/api/health') return Response.json({ status: 'ok', database: 'ok', latest_ride: null })
    if (season === 2019) {
      if (u.pathname === '/api/riders') return Response.json({ ...RIDERS, season: 2019, riders: [rider({ rides: 0, hours: null, tss: null })] })
      if (u.pathname === '/api/races') return Response.json({ ...races(null), season: 2019, races: [] })
      if (u.pathname === '/api/analytics/weekly-training') return Response.json({ ...weekly(null), weeks: [weekly(null).weeks[0]] })
    }
    if (u.pathname === '/api/riders') return Response.json(RIDERS)
    if (u.pathname === '/api/races') return Response.json(races(team))
    if (u.pathname === '/api/analytics/weekly-training') return Response.json(weekly(team))
    return Response.json({ detail: 'Not found.' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

function Where() {
  const location = useLocation()
  return <output data-testid="where">{location.pathname + location.search}</output>
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <App />
      <Where />
    </MemoryRouter>,
  )
}

const strip = () => screen.findByLabelText('2023 season in numbers')

describe('AnalyticsPage', () => {
  it('is the landing page and the only current menu item there', async () => {
    renderAt('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Analytics' })).toBeInTheDocument()
    await strip()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
    const menu = screen.getByRole('navigation', { name: 'Main' })
    expect(within(menu).getByRole('link', { name: 'Analytics' })).toHaveAttribute('aria-current', 'page')
    expect(within(menu).getByRole('link', { name: 'Riders' })).not.toHaveAttribute('aria-current')
  })

  it('is not marked current on another page', async () => {
    renderAt('/races')
    const menu = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(menu).getByRole('link', { name: 'Races' })).toHaveAttribute('aria-current', 'page')
    expect(within(menu).getByRole('link', { name: 'Analytics' })).not.toHaveAttribute('aria-current')
  })

  it('opens on the newest season with the numbers and the four panels', async () => {
    renderAt('/')
    const numbers = await strip()
    expect(within(numbers).getByText('550')).toBeInTheDocument() // rides
    expect(within(numbers).getByText('1,700')).toBeInTheDocument() // hours
    expect(within(numbers).getByText('340')).toBeInTheDocument() // UCI points
    expect(within(numbers).getByText('4 podiums')).toBeInTheDocument()

    for (const title of ['Team training per week', 'Rider training volume', 'Race results by month', 'DS expectations']) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument()
    }
    expect(await screen.findByRole('img', { name: /Hours per week for the team: 1 week with rides/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Hours per rider, 3 riders: most Bo Rider with 800 h/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Race results by month: 300 UCI points/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /DS expectations by month: of 26 rated rider-days/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open riders' })).toHaveAttribute('href', '/riders?season=2023')
    expect(screen.getByRole('link', { name: 'Open races' })).toHaveAttribute('href', '/races?season=2023')
  })

  it('filters every panel by team through the address', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await strip()
    await user.click(screen.getByRole('radio', { name: 'Main team' }))

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/?team=main'))
    expect(await screen.findByRole('img', { name: /Hours per rider, 2 riders/ })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: /average 90 h/ })).toBeInTheDocument()
    const numbers = await strip()
    await waitFor(() => expect(within(numbers).getByText('300')).toBeInTheDocument()) // the main team's UCI points
    expect(within(numbers).getByText('450')).toBeInTheDocument() // rides of the two main-team riders
    expect(requested()).toContain('/api/races?season=2023&team=main')
    expect(requested()).toContain('/api/analytics/weekly-training?season=2023&team=main')
    // Both race panels and the number strip say how many results without a team are left out.
    expect(screen.getAllByText(/14 results have no team/)).toHaveLength(2)
    expect(within(numbers).getByText('14 results without a team left out')).toBeInTheDocument()
    // The Races page has no team filter: the link says so.
    expect(screen.getByRole('link', { name: 'Open races (both teams)' })).toHaveAttribute('href', '/races?season=2023')
    expect(screen.getByRole('link', { name: 'Open riders' })).toHaveAttribute('href', '/riders?season=2023&team=main')
  })

  it('switches the training measure and keeps it in the address', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await strip()
    await user.click(screen.getByRole('radio', { name: 'TSS' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/?measure=tss'))
    expect(await screen.findByRole('img', { name: /TSS per rider, 3 riders/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /TSS per week for the team/ })).toBeInTheDocument()
  })

  it('shows a season outside the race form as missing, not as zero', async () => {
    const user = userEvent.setup()
    renderAt('/?team=main')
    await strip()
    await user.selectOptions(screen.getByLabelText('Season'), '2019')

    const numbers = await screen.findByLabelText('2019 season in numbers')
    // Changing season drops the team filter, and 2019 has no development team to filter by.
    expect(screen.getByTestId('where')).toHaveTextContent('/?season=2019')
    expect(screen.queryByRole('group', { name: 'Team' })).not.toBeInTheDocument()
    expect(within(numbers).getAllByText('No data')).toHaveLength(3) // races, wins, UCI points
    expect(screen.getAllByText('No race results for 2019')).toHaveLength(2)
    expect(screen.getAllByText('The race form holds 2022 to 2025. Try one of those seasons.')).toHaveLength(2)
    expect(await screen.findAllByText('No rides in 2019')).toHaveLength(2)
  })

  it('offers no team choice when every rider of the season is on the development team', async () => {
    const answer = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/seasons' ? Response.json([{ ...SEASONS[0], riders: 3, development_riders: 3 }]) : answer(url),
    )
    renderAt('/?team=main')
    await strip()
    expect(screen.queryByRole('group', { name: 'Team' })).not.toBeInTheDocument()
    // The address asked for the main team, but with no choice the page shows everyone.
    expect(requested()).toContain('/api/races?season=2023')
  })

  it('says where the data ends when that is inside the season', async () => {
    const answer = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string) => {
      if (!url.startsWith('/api/analytics/weekly-training')) return answer(url)
      return Response.json({ ...weekly(null), data_ends: '2023-01-04' })
    })
    renderAt('/')
    expect(await screen.findByText(/The data ends on 4 Jan 2023\./)).toBeInTheDocument()
  })

  it('says the race numbers could not be loaded when only the race request fails', async () => {
    const answer = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith('/api/races') ? Response.json({ detail: 'Database unavailable' }, { status: 503 }) : answer(url),
    )
    renderAt('/')
    const numbers = await strip()
    expect(within(numbers).getByText('550')).toBeInTheDocument() // rides still show
    expect(within(numbers).getAllByText('Could not be loaded')).toHaveLength(3)
    expect(screen.getAllByRole('alert')).toHaveLength(2) // the two race panels
  })

  it('shows the error and retries', async () => {
    // The seasons request fails the first time; everything else answers as usual.
    const answer = fetchMock.getMockImplementation()!
    let failed = false
    fetchMock.mockImplementation(async (url: string) => {
      if (url !== '/api/seasons' || failed) return answer(url)
      failed = true
      return Response.json({ detail: 'Database unavailable' }, { status: 503 })
    })
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    )
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Database unavailable')
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await strip()).toBeInTheDocument()
  })
})
