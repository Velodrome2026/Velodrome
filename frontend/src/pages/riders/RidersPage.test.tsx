import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Rider, RidersResponse, Season } from '../../api'
import { RidersPage } from './RidersPage'

const SEASONS: Season[] = [
  { season: 2024, riders: 2, development_riders: 0, main_team_name: 'Main Team' },
  { season: 2021, riders: 3, development_riders: 1, main_team_name: 'Old Team' },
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
    teams: [{ role: 'main', team_name: 'Main Team', start_date: '2024-01-01', stop_date: '2024-12-31' }],
    rides: 200,
    hours: 600,
    tss: 21000,
    last_ride: '2024-12-30T09:00:00',
    coverage: { power_curve: 0.8, heart_rate: 0, wellness_days: 120 },
    ...over,
  }
}

const RIDERS: Record<number, RidersResponse> = {
  2024: {
    season: 2024,
    summary: { riders: 2, riders_with_rides: 2, rides: 450, hours: 1400, power_curve: 0.84, last_ride: '2024-12-31T10:00:00' },
    riders: [rider({}), rider({ id: 2, name: 'Bo Rider', rides: 250, hours: 800 })],
  },
  2021: {
    season: 2021,
    summary: { riders: 3, riders_with_rides: 2, rides: 500, hours: 1500, power_curve: 0.12, last_ride: '2021-12-31T10:00:00' },
    riders: [
      rider({ id: 3, name: 'Cy Rider', coverage: { power_curve: 0.1, heart_rate: 0.9, wellness_days: 0 } }),
      rider({
        id: 4,
        name: 'Di Mover',
        teams: [
          { role: 'development', team_name: 'Dev', start_date: '2021-01-01', stop_date: '2021-06-30' },
          { role: 'main', team_name: 'Old Team', start_date: '2021-07-01', stop_date: '2021-12-31' },
        ],
        coverage: { power_curve: 0.2, heart_rate: 0.5, wellness_days: 0 },
      }),
      rider({ id: 5, name: 'Ed Young', role: 'development', rides: 0, hours: null, tss: null, last_ride: null, coverage: { power_curve: null, heart_rate: null, wellness_days: 0 } }),
    ],
  },
}

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockImplementation(async (url: string) => {
    const body = url === '/api/seasons' ? SEASONS : RIDERS[Number(new URL(url, 'http://x').searchParams.get('season'))]
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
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
      <Routes>
        <Route path="/riders" element={<><RidersPage /><Where /></>} />
        <Route path="/riders/:id" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('RidersPage', () => {
  it('opens on the newest season with its numbers and riders', async () => {
    renderAt('/riders')
    expect(await screen.findByRole('link', { name: 'Ada Rider' })).toBeInTheDocument()
    const strip = screen.getByLabelText('2024 season in numbers')
    expect(within(strip).getByText('450')).toBeInTheDocument()
    expect(within(strip).getByText('84%')).toBeInTheDocument()
    expect(within(strip).getByText('31 Dec 2024')).toBeInTheDocument()
    // No heart rate anywhere this season: the column is left out and the page says so.
    expect(screen.queryByRole('columnheader', { name: /Heart rate/ })).not.toBeInTheDocument()
    expect(screen.getByText(/No heart rate in the database for 2024/)).toBeInTheDocument()
    // Only one team this season: no team filter or team column.
    expect(screen.queryByRole('group', { name: 'Team' })).not.toBeInTheDocument()
  })

  it('switches season through the address, lists riders without rides apart, marks movers', async () => {
    const user = userEvent.setup()
    renderAt('/riders')
    await screen.findByRole('link', { name: 'Ada Rider' })
    await user.selectOptions(screen.getByLabelText('Season'), '2021')

    expect(await screen.findByRole('link', { name: 'Cy Rider' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/riders?season=2021')
    expect(screen.getByRole('columnheader', { name: /Heart rate/ })).toBeInTheDocument()
    expect(screen.getByText('Moved to the main team in Jul')).toBeInTheDocument()
    // Ed has no rides: not a table row, but named below it.
    const table = screen.getByRole('table')
    expect(within(table).queryByText('Ed Young')).not.toBeInTheDocument()
    expect(screen.getByText(/No rides recorded for 1 rider/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ed Young' })).toHaveAttribute('href', '/riders/5')
  })

  it('filters by team when the season has a development team', async () => {
    const user = userEvent.setup()
    renderAt('/riders?season=2021')
    await screen.findByRole('link', { name: 'Cy Rider' })
    await user.click(screen.getByRole('radio', { name: 'Development' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('team=development'))
    expect(screen.queryByRole('link', { name: 'Cy Rider' })).not.toBeInTheDocument()
    expect(screen.getByText('No rides recorded for these riders')).toBeInTheDocument()
  })

  it('shows the error and retries', async () => {
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ detail: 'Database unavailable' }), { status: 503 }))
    const user = userEvent.setup()
    renderAt('/riders')
    expect(await screen.findByRole('alert')).toHaveTextContent('Database unavailable')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'Ada Rider' })).toBeInTheDocument()
  })
})
