import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Compare, CompareRider, Rider, RidersResponse, Season } from '../../api'
import type { ChartTokens } from '../../charts/theme'
import { parseRiderIds, placeShort, placeText, radarOption } from './compare'
import { ComparePage } from './ComparePage'

const SEASONS: Season[] = [
  { season: 2023, riders: 3, development_riders: 0, main_team_name: 'Main' },
  { season: 2022, riders: 3, development_riders: 0, main_team_name: 'Main' },
]

const rosterRider = (id: number, name: string): Rider => ({
  id, name, nation: null, age: 25, status: 'rider', role: 'main', team_name: 'Main', teams: [],
  rides: 100, hours: 300, tss: 10000, last_ride: null, coverage: { power_curve: 1, heart_rate: 1, wellness_days: 0 },
})
const ROSTER: RidersResponse = {
  season: 2023,
  summary: { riders: 3, riders_with_rides: 3, rides: 300, hours: 900, power_curve: 1, last_ride: null },
  riders: [rosterRider(1, 'Ann One'), rosterRider(2, 'Bo Two'), rosterRider(3, 'Cy Three')],
}

const cmpRider = (id: number, name: string, ranks: (number | null)[]): CompareRider => ({
  id, name, role: 'main', age: 25, nation: null, rides: 100, hours: 300, tss: 10000,
  // A percentile p on a 30-rider team gives place 30 − round(p × 29 / 100), so 100 is 1st and 0 is 30th.
  power: [5, 60, 300, 1200].map((seconds, i) => {
    const p = ranks[i]
    return {
      seconds, watts: 400, wkg: p === null ? null : 6, percentile: p, place: p === null ? null : 30 - Math.round((p * 29) / 100),
      of: p === null ? null : 30, date: null, ride_id: null,
    }
  }),
  peak_fitness: 150, peak_fitness_date: '2023-05-20', resting_hr: null, sleep_hours: 8.25, weight_kg: 70,
  weight_date: '2023-02-20', wellness_days: 10,
  answered_days: 200, freshness: 6, mood: 7.5, coach_rating: 8, race_days: 30, best_rank: 2, ds_score: 4.4, ds_met: 0.8,
  illnesses: 2, injuries: 1, crashes: 0, days_disrupted: 5,
})
const COMPARE: Compare = {
  season: 2023,
  period: { start: '2023-01-01', end: '2023-12-31' },
  team_riders: 30,
  team: [5, 60, 300, 1200].map((seconds) => ({ seconds, riders: 29, p10_wkg: 5, p50_wkg: 6, p90_wkg: 7 })),
  riders: [cmpRider(1, 'Ann One', [90, 80, 20, 10]), cmpRider(2, 'Bo Two', [10, 30, 95, null])],
}

const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockImplementation(async (url: string) => {
    const u = new URL(url, 'http://x')
    if (u.pathname === '/api/seasons') return Response.json(SEASONS)
    if (u.pathname === '/api/riders') return Response.json(ROSTER)
    if (u.pathname === '/api/compare') {
      const from = u.searchParams.get('from')
      const to = u.searchParams.get('to')
      if (!from || !to) return Response.json(COMPARE)
      // A window: echoed back, with too few riders for places at 5 s and 1 min.
      return Response.json({ ...COMPARE, period: { start: from, end: to }, team: COMPARE.team.filter((t) => t.seconds >= 300) })
    }
    return Response.json({ detail: 'not found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

function Where() {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Where />
      <Routes>
        <Route path="/compare" element={<ComparePage />} />
      </Routes>
    </MemoryRouter>,
  )

describe('Compare page', () => {
  it('asks for riders, and picking one puts it in the address', async () => {
    renderAt('/compare')
    expect(await screen.findByText('Pick riders to compare')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Bo Two' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/compare?riders=2')
    expect(screen.getByRole('button', { name: 'Bo Two' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows power places (#1 = best) and the side-by-side table for the riders in the address', async () => {
    renderAt('/compare?season=2023&riders=1,2')
    const side = await screen.findByRole('table', { name: 'Riders side by side in 2023' })
    expect(within(side).getByRole('link', { name: 'Ann One' })).toHaveAttribute('href', '/riders/1?season=2023')
    expect(within(side).getAllByText('80%')).toHaveLength(2) // DS met expectations
    expect(within(side).getAllByText('150 (20 May 2023)')).toHaveLength(2)
    expect(within(side).getAllByText('70.0 (20 Feb 2023)')).toHaveLength(2) // the weigh-in W/kg uses, with its day
    // Bo Two: percentiles 10, 30, 95, none -> 27th, 21st, 2nd of 30, no place.
    expect(
      screen.getByRole('img', { name: /Bo Two: 5 s 27th of 30 on the team, 1 min 21st of 30 on the team, 5 min 2nd of 30 on the team, 20 min no place/ }),
    ).toBeInTheDocument()
    const power = screen.getByRole('table', { name: 'Best power in W/kg in 2023 and place on the team' })
    const bo = within(power).getByRole('row', { name: /Bo Two/ })
    expect(within(bo).getByText('#2')).toBeInTheDocument()
    expect(within(bo).getByText(', 2nd of 30 on the team')).toBeInTheDocument() // for screen readers
    // One team size only: the description doesn't give the roster count, which would clash with "of 30".
    expect(screen.getByText(/against the team riders with power in 2023/)).toBeInTheDocument()
    expect(screen.queryByText(/riders on the team in 2023/)).toBeNull()
    expect(screen.getByText(/#2, for example, is the second-best season best among/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear riders' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/compare?season=2023')
  })

  it('compares a month: asks the API for its days, names it, and says where places are missing', async () => {
    renderAt('/compare?season=2023&riders=1,2&period=month&month=3')
    expect(await screen.findByRole('table', { name: 'Riders side by side in March 2023' })).toBeInTheDocument()
    const asked = fetchMock.mock.calls.map(([url]) => String(url)).find((url) => url.startsWith('/api/compare'))
    expect(asked).toContain('&from=2023-03-01&to=2023-03-31')
    expect(screen.getByRole('radio', { name: 'Month' })).toBeChecked()
    expect(screen.getByRole('combobox', { name: 'Month in 2023' })).toHaveValue('3')
    expect(screen.getByText(/Best W\/kg at four durations in March 2023/)).toBeInTheDocument()
    expect(screen.getByText(/No places at 5 s, 1 min: fewer than five team riders have power there in March 2023\./)).toBeInTheDocument()
    expect(screen.getByText(/#2, for example, is the second best in March 2023 among/)).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Best power in W/kg in March 2023 and place on the team' })).toBeInTheDocument()
  })

  it('names the window in the empty state, against the riders with power in it', async () => {
    renderAt('/compare?season=2023&period=month&month=3')
    expect(await screen.findByText(/placed against the team riders with power in March 2023/)).toBeInTheDocument()
  })

  it('keeps the window in the address: dates start from the month, and a new season starts again', async () => {
    const user = userEvent.setup()
    renderAt('/compare?season=2023&riders=1,2&period=month&month=3')
    await screen.findByRole('table', { name: 'Riders side by side in March 2023' })
    await user.click(screen.getByRole('radio', { name: 'Dates' }))
    expect(screen.getByTestId('where')).toHaveTextContent('period=dates&from=2023-03-01&to=2023-03-31')
    expect(screen.getByLabelText('From')).toHaveValue('2023-03-01')
    expect(screen.getByLabelText('To')).toHaveAttribute('max', '2023-12-31')
    await user.selectOptions(screen.getByLabelText('Season'), '2022')
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/compare\?season=2022$/)
  })

  it('reads an unusable window in the address as the whole season', async () => {
    renderAt('/compare?season=2023&riders=1,2&period=dates&from=2023-03-10&to=2023-03-01')
    expect(await screen.findByRole('table', { name: 'Riders side by side in 2023' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Whole season' })).toBeChecked()
  })
})

describe('compare helpers', () => {
  it('reads rider ids from the address', () => {
    expect(parseRiderIds('3,1,3,x,-2')).toEqual([3, 1])
    expect(parseRiderIds('1,2,3,4,5,6,7')).toHaveLength(6)
    expect(parseRiderIds(null)).toEqual([])
  })

  it('draws one polygon per rider (missing ranks at the centre) over the team rings', () => {
    const tokens = new Proxy({}, { get: (_, k) => (k === 'series' ? ['a', 'b', 'c', 'd', 'e', 'f'] : '#000') }) as ChartTokens
    const option = radarOption(COMPARE, tokens) as { series: { data: { name: string; value: number[] }[] }[] }
    expect(option.series[0].data.map((d) => d.value[0])).toEqual([75, 25, 50])
    expect(option.series[1].data.map((d) => d.value)).toEqual([[90, 80, 20, 10], [10, 30, 95, 0]])
  })

  it('names an axis with no places, since its riders are drawn at the centre', () => {
    const tokens = new Proxy({}, { get: (_, k) => (k === 'series' ? ['a', 'b', 'c', 'd', 'e', 'f'] : '#000') }) as ChartTokens
    const fewRiders = { ...COMPARE, team: COMPARE.team.filter((t) => t.seconds !== 5) } // too few riders at 5 s
    const option = radarOption(fewRiders, tokens) as { radar: { indicator: { name: string }[] } }
    expect(option.radar.indicator.map((i) => i.name)).toEqual(['5 s\nno places', '1 min\nshort climb', '5 min\nVO2max', '20 min\nthreshold'])
  })

  it('shows "#2" and its spoken text together, or neither', () => {
    const point = COMPARE.riders[1].power[2] // Bo Two, 5 min: 2nd of 30
    expect([placeShort(point), placeText(point)]).toEqual(['#2', '2nd of 30 on the team'])
    const noCount = { ...point, of: null }
    expect([placeShort(noCount), placeText(noCount)]).toEqual([null, null])
  })
})
