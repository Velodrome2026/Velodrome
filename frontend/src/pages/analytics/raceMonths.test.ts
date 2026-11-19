import { describe, expect, it } from 'vitest'
import type { RaceList, RaceSummary } from '../../api'
import { expectationsSummary, noRacesText, raceMonths, resultRows, resultsSummary, withoutTeamNote } from './raceMonths'

function race(over: Partial<RaceSummary>): RaceSummary {
  return {
    slug: 'race',
    name: 'Race',
    race_class: '1.Pro',
    start: '2023-04-16',
    end: '2023-04-16',
    stage_race: false,
    days: 1,
    riders: 7,
    best: null,
    wins: 0,
    podiums: 0,
    uci_points: 0,
    expectations: { Below: 0, Met: 0, Above: 0 },
    ...over,
  }
}

const RACES = [
  race({ slug: 'amstel', uci_points: 40, podiums: 1, expectations: { Below: 1, Met: 5, Above: 1 } }),
  race({ slug: 'liege', start: '2023-04-23', end: '2023-04-23', uci_points: 10, expectations: { Below: 2, Met: 1, Above: 0 } }),
  // A stage race that runs into July counts whole in June, the month it starts.
  race({ slug: 'tour', start: '2023-06-29', end: '2023-07-21', stage_race: true, wins: 2, podiums: 3, uci_points: 300, expectations: { Below: 0, Met: 10, Above: 6 } }),
]

function list(over: Partial<RaceList['totals']> = {}, seasons = [2025, 2024, 2023, 2022]): RaceList {
  return {
    season: 2023,
    seasons,
    data_ends: '2025-02-09',
    totals: { races: 3, race_days: 25, rider_days: 150, wins: 2, podiums: 4, uci_points: 350, expectations: { Below: 3, Met: 16, Above: 7 }, unmatched_rows: 0, without_team_rows: 0, ...over },
    races: RACES,
  }
}

describe('raceMonths', () => {
  const months = raceMonths(RACES)

  it('has all twelve months and totals each race in the month it starts', () => {
    expect(months.map((m) => m.label)).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'])
    expect(months[3]).toMatchObject({ races: 2, uci_points: 50, podiums: 1, wins: 0, expectations: { Below: 3, Met: 6, Above: 1 } })
    expect(months[5]).toMatchObject({ races: 1, uci_points: 300, wins: 2 })
    expect(months[6].races).toBe(0)
  })

  it('gives the results chart a row each for points, podiums and wins', () => {
    const rows = resultRows(months)
    expect(rows.map((r) => r.name)).toEqual(['UCI points', 'Podiums', 'Wins'])
    expect(rows[0].values[5]).toBe(300)
    expect(rows[2].values[3]).toBe(0)
  })

  it('summarises the results', () => {
    expect(resultsSummary(months)).toBe(
      'Race results by month: 350 UCI points, 4 podiums and 2 wins over 2 months with races. Most points in Jun: 300.',
    )
    expect(resultsSummary(raceMonths([]))).toBe('No race results this season.')
  })

  it('summarises the DS verdicts and names the weakest month', () => {
    expect(expectationsSummary(months)).toBe(
      'DS expectations by month: of 26 rated rider-days, 7 above, 16 met and 3 below expectations. ' +
        'Lowest share met or above in Apr: 70%.',
    )
    expect(expectationsSummary(raceMonths([race({})]))).toBe('No DS ratings this season.')
  })
})

describe('notes', () => {
  it('says how many results a single team leaves out, and nothing for both teams', () => {
    expect(withoutTeamNote(list({ without_team_rows: 12 }), 'main')).toBe(
      "12 results have no team (a name not yet matched to a rider, or a rider not on this season's roster) and are left out.",
    )
    expect(withoutTeamNote(list({ without_team_rows: 1 }), 'main')).toMatch(/^1 result has no team .* and is left out\.$/)
    expect(withoutTeamNote(list({ without_team_rows: 12 }), null)).toBeNull()
    expect(withoutTeamNote(list(), 'main')).toBeNull()
  })

  it('explains an empty season by what the race form covers', () => {
    expect(noRacesText(list(), 2019)).toBe('The race form holds 2022 to 2025. Try one of those seasons.')
    expect(noRacesText(list(), 2023)).toBe('No results for this team in the race form this season. Try All.')
    expect(noRacesText(list({}, []), 2023)).toBe('The race form in the database has no results.')
  })
})
