import { describe, expect, it } from 'vitest'
import type { Rider, TrainingWeek } from '../../api'
import { rankRiders, riderVolumeSummary, ridersOf, startsMonth, trainingTotals, weeklyRows, weeklySummary } from './training'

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

const RIDERS = [
  rider({}),
  rider({ id: 2, name: 'Bo Rider', rides: 250, hours: 800, tss: null }),
  rider({ id: 3, name: 'Cy Young', role: 'development', rides: 100, hours: 300, tss: 9000 }),
  rider({ id: 4, name: 'Di Rested', rides: 0, hours: null, tss: null }),
]

const week = (over: Partial<TrainingWeek>): TrainingWeek => ({ start: '2024-01-01', rides: 0, hours: 0, tss: 0, riders: 0, ...over })

describe('team filter and totals', () => {
  it('keeps one team, or everyone', () => {
    expect(ridersOf(RIDERS, 'all')).toHaveLength(4)
    expect(ridersOf(RIDERS, 'development').map((r) => r.name)).toEqual(['Cy Young'])
  })

  it('totals rides and hours, reading a rider without rides as nothing ridden', () => {
    expect(trainingTotals(RIDERS)).toEqual({ riders: 4, withRides: 3, rides: 550, hours: 1700 })
    expect(trainingTotals([])).toEqual({ riders: 0, withRides: 0, rides: 0, hours: 0 })
  })
})

describe('rider ranking', () => {
  it('puts the most hours first and leaves out riders without rides', () => {
    expect(rankRiders(RIDERS, 'hours').map((r) => r.name)).toEqual(['Bo Rider', 'Ada Rider', 'Cy Young'])
  })

  it('leaves out a rider with no TSS recorded instead of drawing a zero', () => {
    expect(rankRiders(RIDERS, 'tss').map((r) => r.name)).toEqual(['Ada Rider', 'Cy Young'])
  })

  it('says who rode most and least', () => {
    expect(riderVolumeSummary(rankRiders(RIDERS, 'hours'), 'hours')).toBe(
      'Hours per rider, 3 riders: most Bo Rider with 800 h, middle 600 h, least Cy Young with 300 h.',
    )
    expect(riderVolumeSummary([], 'hours')).toBe('No rides this season.')
  })
})

describe('weekly training', () => {
  const weeks = [
    week({}),
    week({ start: '2024-01-08', rides: 40, hours: 120, tss: 6000, riders: 20 }),
    week({ start: '2024-01-15', rides: 60, hours: 180, tss: 8000, riders: 25 }),
  ]

  it('has a row for the chosen measure and a row for the riders who rode', () => {
    const rows = weeklyRows(weeks, 'tss')
    expect(rows.map((r) => r.name)).toEqual(['TSS', 'Riders who rode'])
    expect(rows[0].values).toEqual([0, 6000, 8000])
    expect(rows[1].values).toEqual([0, 20, 25])
  })

  it('labels each month once and not the December week a season can start in', () => {
    const starts = (dates: string[]) => dates.map((start) => week({ start }))
    const y2023 = starts(['2022-12-26', '2023-01-02', '2023-01-09', '2023-01-30', '2023-02-06'])
    expect(y2023.map((_, i) => startsMonth(y2023, i))).toEqual([false, true, false, false, true])
    const y2024 = starts(['2024-01-01', '2024-01-08'])
    expect(y2024.map((_, i) => startsMonth(y2024, i))).toEqual([true, false])
  })

  it('summarises the weeks that had rides', () => {
    expect(weeklySummary(weeks, 'hours')).toBe(
      'Hours per week for the team: 2 weeks with rides, average 150 h, highest 180 h in the week of 15 Jan 2024. ' +
        'At most 25 riders rode in one week.',
    )
    expect(weeklySummary([week({})], 'hours')).toBe('No rides this season.')
  })
})
