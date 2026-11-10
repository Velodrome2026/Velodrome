import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataQuality } from '../../api'
import { DataQualityPage } from './DataQualityPage'

const name = (n: string, rows: number, extra: Partial<DataQuality['names_to_review'][number]> = {}) => ({
  name: n, rows, tables: ['responses', 'weights'], first_date: '2023-01-01', last_date: '2023-06-01', suggestion: null, method: null, note: null, ...extra,
})

const Q: DataQuality = {
  generated: '2026-11-10T12:00:00',
  seasons: [2023, 2024],
  sources: [
    { key: 'rides', label: 'Rides (TrainingPeaks)', unit: 'rides', first: '2005-01-25', last: '2024-12-31', per_season: { '2023': 7942, '2024': 7565 } },
    { key: 'questionnaire', label: 'Daily questionnaire', unit: 'answers', first: '2021-12-15', last: '2024-08-14', per_season: { '2023': 11684 } },
  ],
  name_summary: [
    { status: 'auto', names: 112, rows: 900 },
    { status: 'confirmed', names: 0, rows: 0 },
    { status: 'review', names: 2, rows: 30 },
    { status: 'not_a_rider', names: 1, rows: 1 },
    { status: 'no_match', names: 1, rows: 69 },
  ],
  names_to_review: [name('Tom Van', 20, { suggestion: 'Tom Van Asbroeck', method: 'shortened name' })],
  names_unmatched: [name('Viggo Moore', 69)],
  roster_gaps: [name('Domenico Pozzovivo', 10, { suggestion: 'Domenico Pozzovivo', method: 'not on our roster' })],
  not_riders: [],
  duplicate_riders: [{ other_id: 11618, rider_id: 22630, name: 'Derek Gee', reason: 'same name and birth date' }],
  double_uploads_per_season: { '2023': 1 },
  double_uploads_total: 1,
  double_uploads_exact: 1,
  double_uploads_latest: [
    { rider_id: 7, rider_name: 'Rider Seven', first_ride: 10, second_ride: 11, start: '2023-03-01T08:00:00', minutes_apart: 0, hours: 2, other_hours: 2, exact: true },
  ],
  cleaning: [{ rule: 'TSS over 1,000', rows: 30, action: 'TSS shown as –' }],
  race_names_lost_accents: [{ name: 'Crit?rium du Dauphin?', rows: 12 }],
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(Q)))
})
afterEach(() => vi.unstubAllGlobals())

describe('Data quality page', () => {
  it('summarises coverage and every problem with who can fix it', async () => {
    render(
      <MemoryRouter>
        <DataQualityPage />
      </MemoryRouter>,
    )
    const strip = await screen.findByLabelText('Data quality in numbers')
    expect(within(strip).getByText('90%')).toBeInTheDocument() // 900 of 1,000 rows linked
    const coverage = screen.getByRole('table', { name: 'Data per source and season' })
    expect(within(coverage).getByText('11,684')).toBeInTheDocument()
    expect(within(coverage).getByText('14 Aug 2024')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Names waiting for review' })).toHaveTextContent('Tom Van Asbroeck')
    expect(screen.getByRole('table', { name: 'Names not in the database' })).toHaveTextContent('Questionnaire, Lab tests')
    expect(screen.getByRole('table', { name: 'Roster gaps' })).toHaveTextContent('Domenico Pozzovivo')
    expect(screen.getByRole('link', { name: '11' })).toHaveAttribute('href', '/riders/7/rides/11')
    expect(screen.getByText('Exact copy')).toBeInTheDocument()
    expect(screen.getByText(/drop exact copies \(1 of the 1 pairs\)/)).toBeInTheDocument()
    expect(screen.getByText('Crit?rium du Dauphin?')).toBeInTheDocument()
    expect(screen.getAllByText('Roster owner')).toHaveLength(2)
  })
})
