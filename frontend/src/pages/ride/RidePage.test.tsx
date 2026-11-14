import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RideDetail, RidePoint } from '../../api'
import { PageTitleContext, type PageTitle } from '../../layout/pageTitle'

// ECharts can't draw in jsdom: a stand-in that exposes the instance calls the page makes.
const dispatchAction = vi.fn()
vi.mock('../../charts/Chart', () => ({
  Chart: ({ summary, onReady }: { summary: string; onReady?: (c: unknown) => void }) => {
    onReady?.({ dispatchAction })
    return <div role="img" aria-label={summary} />
  },
}))

const { RidePage } = await import('./RidePage')
const { RouteTrace } = await import('./RouteTrace')

function pt(minute: number, over: Partial<RidePoint> = {}): RidePoint {
  return {
    minute, power: 200 + minute, heart_rate: 140, cadence: 90, speed_kmh: 32, altitude_m: 100 + minute,
    distance_km: minute * 0.5, left_pct: null, temperature_c: 20, lat: 32 + minute / 100, lon: 34 + minute / 100,
    ...over,
  }
}

const RIDE: RideDetail = {
  id: 9,
  rider_id: 7,
  rider_name: 'Ada Rider',
  start: '2024-05-01T09:30:00',
  title: 'Stage 2',
  is_race: true,
  summary: { hours: 3.5, distance_km: 110.4, elevation_m: 1800, tss: 190, intensity_factor: 0.78, avg_power: 230, normalized_power: 270, avg_hr: 140, avg_hr_source: 'minutes' },
  best_power: [{ seconds: 5, watts: 1200 }, { seconds: 1200, watts: 360 }],
  points: [0, 1, 2, 3, 4, 5].map((m) => pt(m)),
  route_ends_hidden: true,
}

const OLD: RideDetail = { ...RIDE, id: 10, start: '2020-05-01T09:30:00', title: null, is_race: false, best_power: [], points: [], route_ends_hidden: false }

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/rides/9') return Response.json(RIDE)
    if (url === '/api/rides/10') return Response.json(OLD)
    return Response.json({ detail: 'No ride with this id for a team rider.' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  dispatchAction.mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

function renderAt(url: string) {
  function Shell() {
    const [title, setTitle] = useState<PageTitle | null>(null)
    return (
      <PageTitleContext.Provider value={setTitle}>
        <output data-testid="title">{title ? `${title.back?.label} > ${title.title} (${title.back?.to})` : ''}</output>
        <Routes>
          <Route path="/riders/:riderId/rides/:rideId" element={<RidePage />} />
        </Routes>
      </PageTitleContext.Provider>
    )
  }
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Shell />
    </MemoryRouter>,
  )
}

describe('RidePage', () => {
  it('shows the ride, names itself after the ride and links back to the rider and season', async () => {
    renderAt('/riders/7/rides/9')
    expect(await screen.findByText(/1 May 2024, started 09:30/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('title')).toHaveTextContent('Ada Rider > Stage 2 (/riders/7?season=2024)'))
    const strip = screen.getByLabelText('Ride in numbers')
    expect(within(strip).getByText('3:30:00')).toBeInTheDocument()
    expect(within(strip).getByText('From the minute data')).toBeInTheDocument()
    expect(screen.getByText('Race')).toBeInTheDocument()
    // Left/right balance was not recorded: named, not drawn.
    expect(screen.getByText(/Not recorded: left leg share/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Minute-by-minute data over 0:05/ })).toBeInTheDocument()
    expect(screen.getByText(/first and last kilometre are hidden/)).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Best power in this ride' })).toHaveTextContent('1,200')
  })

  it('steps through the minutes with the keyboard and shows them on the charts', async () => {
    renderAt('/riders/7/rides/9')
    const charts = await screen.findByRole('group', { name: /Use the arrow keys/ })
    fireEvent.keyDown(charts, { key: 'ArrowRight' })
    fireEvent.keyDown(charts, { key: 'ArrowRight' })
    expect(dispatchAction).toHaveBeenLastCalledWith({ type: 'showTip', seriesIndex: 0, dataIndex: 1 })
    fireEvent.keyDown(charts, { key: 'End' })
    expect(dispatchAction).toHaveBeenLastCalledWith({ type: 'showTip', seriesIndex: 0, dataIndex: 5 })
    expect(screen.getByText('0:05, 2.5 km')).toBeInTheDocument()
    fireEvent.keyDown(charts, { key: 'Escape' })
    expect(dispatchAction).toHaveBeenLastCalledWith({ type: 'hideTip' })
  })

  it('explains rides without minute data', async () => {
    renderAt('/riders/7/rides/10')
    expect(await screen.findByText('No minute-by-minute data for this ride')).toBeInTheDocument()
    expect(screen.getByText('No best-power values')).toBeInTheDocument()
    expect(screen.queryByText('Route')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('title')).toHaveTextContent('Ride on 1 May 2020'))
  })

  it('says so for an unknown ride', async () => {
    renderAt('/riders/7/rides/1')
    expect(await screen.findByText('No ride with this id')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to the rider' })).toHaveAttribute('href', '/riders/7')
  })
})

describe('RouteTrace', () => {
  it('draws one marker when the ride starts and ends in the same place', () => {
    const loop = [0, 1, 2, 3].map((m) => pt(m, { lat: [32, 32.1, 32.1, 32.0001][m], lon: [34, 34, 34.1, 34.0001][m] }))
    render(<RouteTrace points={loop} activeIndex={null} onHover={() => {}} />)
    expect(screen.getByText('Start and finish')).toBeInTheDocument()
    expect(screen.queryByText('Finish')).not.toBeInTheDocument()
  })

  it('says when there is no GPS', () => {
    render(<RouteTrace points={[pt(0, { lat: null, lon: null }), pt(1, { lat: null, lon: null })]} activeIndex={null} onHover={() => {}} />)
    expect(screen.getByText(/No GPS for this ride/)).toBeInTheDocument()
  })
})
