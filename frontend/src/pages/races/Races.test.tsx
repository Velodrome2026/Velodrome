import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RaceDetail, RaceList, RaceResult } from '../../api'
import type { ChartTokens } from '../../charts/theme'
import { PageTitleContext, type PageTitle } from '../../layout/pageTitle'
import { formatGap } from '../../lib/format'
import { gcLines, gcOption } from './raceCharts'
import { RacePage } from './RacePage'
import { RacesPage } from './RacesPage'

const result = (over: Partial<RaceResult>): RaceResult => ({
  date: '2023-05-06', race: "Giro d'Italia", slug: 'giro-d-italia', stage: 'Stage 1 (ITT)', stage_number: 1, race_class: '2.UWT',
  rider_id: 7, rider_name: 'Rider Seven', status: 'F', rank: 20, gap_s: 60, uci_points: 0, gc_rank: 20, gc_gap_s: 60, gc_uci_points: 0,
  ds_fitness: 4, ds_race_iq: 5, ds_health: null, ds_attitude: null, ds_score: 4.5, ds_expectations: 'Met',
  self_fitness: null, self_performance: null, self_plan_execution: null, self_score: null,
  duration_s: 3000, distance_km: 19.6, climbing_m: 100, avg_power: 400, normalized_power: 410, intensity_factor: 1.0, tss: 60,
  kj: 1200, temp_avg: 20, mass_kg: 70, best: [{ seconds: 1200, watts: 420, wkg: 6 }],
  ...over,
})

const RESULTS: RaceResult[] = [
  result({}),
  result({ rider_id: null, rider_name: 'SOMEONE Typed', rank: null, status: 'DNF', gap_s: null, gc_rank: null, ds_expectations: 'Below' }),
  result({ date: '2023-05-07', stage: 'Stage 2', stage_number: 2, rank: 2, gap_s: 0, gc_rank: 12 }),
  result({ date: '2023-05-08', stage: 'Stage 3', stage_number: 3, rank: 2, gc_rank: 9, ds_expectations: 'Above' }),
]

const LIST: RaceList = {
  season: 2023, seasons: [2025, 2024, 2023], data_ends: '2025-02-09',
  totals: { races: 1, race_days: 3, rider_days: 4, wins: 0, podiums: 2, uci_points: 40, expectations: { Below: 1, Met: 2, Above: 1 }, unmatched_rows: 1, without_team_rows: 0 },
  races: [{
    slug: 'giro-d-italia', name: "Giro d'Italia", race_class: '2.UWT', start: '2023-05-06', end: '2023-05-08', stage_race: true, days: 3, riders: 2,
    best: { rank: 2, rider_name: 'Rider Seven', rider_id: 7, stage: 'Stage 2' }, wins: 0, podiums: 2, uci_points: 40, expectations: { Below: 1, Met: 2, Above: 1 },
  }],
}
const DETAIL: RaceDetail = { season: 2023, slug: 'giro-d-italia', name: "Giro d'Italia", race_class: '2.UWT', start: '2023-05-06', end: '2023-05-08', stage_race: true, results: RESULTS }

const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockImplementation(async (url: string) => {
    const u = new URL(url, 'http://x')
    if (u.pathname === '/api/races') return Response.json(LIST)
    if (u.pathname === '/api/races/2023/giro-d-italia') return Response.json(DETAIL)
    return Response.json({ detail: 'No results for this race in this season.' }, { status: 404 })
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

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Shell>
        <Routes>
          <Route path="/races" element={<RacesPage />} />
          <Route path="/races/:season/:slug" element={<RacePage />} />
        </Routes>
      </Shell>
    </MemoryRouter>,
  )

describe('Races page', () => {
  it('lists the season’s races with totals and links to each race', async () => {
    renderAt('/races')
    const strip = await screen.findByLabelText('2023 races in numbers')
    expect(within(strip).getByText('75%')).toBeInTheDocument() // 3 of 4 verdicts met or above
    expect(within(strip).getByText('2 podiums')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: "Giro d'Italia" })).toHaveAttribute('href', '/races/2023/giro-d-italia')
    expect(screen.getByText(/1 results are under names not yet matched/)).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Season'), '2024')
    expect(screen.getByTestId('where')).toHaveTextContent('/races?season=2024')
  })
})

describe('Race page', () => {
  it('shows results per day, the GC chart and links back to the season', async () => {
    renderAt('/races/2023/giro-d-italia')
    expect(await screen.findByLabelText("Giro d'Italia 2023 in numbers")).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('title')).toHaveTextContent("Races > Giro d'Italia 2023 (/races?season=2023)"))
    expect(screen.getByText('Rider Seven, 2 times')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /GC position after each stage for 1 riders: Rider Seven ended 9/ })).toBeInTheDocument()
    const table = screen.getByRole('table', { name: "Giro d'Italia 2023 results" })
    expect(within(table).getByText('DNF')).toHaveAttribute('title', 'Did not finish')
    expect(within(table).getByText('SOMEONE Typed').tagName).toBe('SPAN') // unmatched: no link
    expect(within(table).getByText('s.t.')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Day'), '2023-05-08')
    expect(screen.getByText('1 results on Stage 3, 8 May 2023.')).toBeInTheDocument()
  })

  it('says when a race has no results', async () => {
    renderAt('/races/2023/nope')
    expect(await screen.findByText('No results for this race')).toBeInTheDocument()
  })
})

describe('GC chart', () => {
  const tokens = new Proxy({}, { get: (_, k) => (k === 'series' ? ['a', 'b', 'c', 'd', 'e', 'f'] : '#000') }) as ChartTokens
  it('one line per rider with GC on at least two days, best final GC first', () => {
    const other = RESULTS.map((r) => ({ ...r, rider_id: 8, rider_name: 'Eight', gc_rank: r.gc_rank ? r.gc_rank - 5 : null }))
    const { days, lines } = gcLines([...RESULTS, ...other])
    expect(days.map((d) => d.number)).toEqual([1, 2, 3])
    expect(lines.map((l) => l.rider)).toEqual(['Eight', 'Rider Seven'])
    expect(gcOption([RESULTS[0]], tokens)).toBeNull()
  })

  it('formats gaps', () => {
    expect(formatGap(0)).toBe('s.t.')
    expect(formatGap(75)).toBe('+1:15')
    expect(formatGap(3723)).toBe('+1:02:03')
  })
})
